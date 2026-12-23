import { useEffect, useState } from 'react'
import { Transect } from './Transect'
import { Monitor } from './Monitor'
import { agoWords, stamp } from './lib/time'
import Basin from './Basin'
import Method from './Method'

type Lang = 'ar' | 'en'
type Reading = { temp: number; hum: number; wind: number; precip: number; at: string; intervalS: number }

/** The API returns an offsetless local-looking string even when the request asks for UTC.
 *  Parsing it with `new Date(s)` would read it as browser-local and then print it as UTC.
 *  Anything without an explicit offset is UTC here, and that is stated once, in one place. */
const asUtc = (s: string) => (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(s) ? s : s + 'Z')

const T = {
  ar: {
    nav: 'MIDEX SEOUL',
    lang: 'English',
    eyebrow: 'سيول · فرز مبدئي لمخاطر السيول في مصر',
    h1: 'أين يتحول المطر إلى سيل',
    lede: 'يقرأ الموقعُ المطرَ من نماذج الطقس والأقمار الصناعية، ويحوّله إلى مستوى فرز واحد لكل حوض وادٍ. مستوى فرز، لا تحذير، ولا قرار إخلاء.',
    panel: 'قراءة الآن · القاهرة',
    temp: 'الحرارة', hum: 'الرطوبة', wind: 'الرياح', rain: 'التراكم',
    loading: 'جارٍ قراءة الطقس من «أوبن ميتيو»…',
    errTitle: 'تعذّرت القراءة الآن.',
    errBody: 'لم يصل رد من خدمة الطقس. لا تُعرض أرقام قديمة مكانها. أعد المحاولة بعد قليل.',
    retry: 'إعادة المحاولة',
    srcLabel: 'المصدر',
    truthTitle: 'ما لا يفعله هذا الموقع',
    truth: 'هذا الموقع لا يقرأ أي نشرة تحذير رسمية. التحذيرات الرسمية في مصر تصدر عن الهيئة العامة للأرصاد الجوية (ema.gov.eg)، وعن وزارة الموارد المائية والري (mwri.gov.eg) التي تدير مركز التنبؤ بالفيضان. في حالة خطر وشيك، اتبع تحذيرات الجهة الرسمية وليس هذا الموقع.',
    footL: 'كل رقم يحمل مصدره ووقت قراءته.',
    footR: 'بيانات الطقس: أوبن ميتيو · رخصة CC BY 4.0',
    precipNote: 'مطر وزخات وثلج، مجموعًا لا مطرًا فقط.',
  },
  en: {
    nav: 'MIDEX SEOUL',
    lang: 'العربية',
    eyebrow: 'Flash-flood screening · Egypt',
    h1: 'Where rain becomes a flood',
    lede: 'Reads rainfall from weather models and satellites, and turns it into one screening level per wadi catchment. A screening level, not a warning, and never an evacuation decision.',
    panel: 'Reading now · Cairo',
    temp: 'Temperature', hum: 'Humidity', wind: 'Wind', rain: 'Precipitation',
    loading: 'Reading weather from Open-Meteo…',
    errTitle: 'This reading is unavailable.',
    errBody: 'No response from the weather service. Nothing stale is shown in its place. Try again shortly.',
    retry: 'Try again',
    srcLabel: 'Source',
    truthTitle: 'What this site does not do',
    truth: 'This site does not read any official warning feed. Official warnings in Egypt are issued by the Egyptian Meteorological Authority (ema.gov.eg) and the Ministry of Water Resources and Irrigation (mwri.gov.eg), which runs the flood forecasting centre. In an imminent hazard, follow the official authority, not this site.',
    footL: 'Every number carries its source and the time it was read.',
    footR: 'Weather data: Open-Meteo · CC BY 4.0',
    precipNote: 'rain, showers and snow, as one total, not rain alone.',
  },
}

const CAIRO = { lat: 30.0444, lng: 31.2357 }

function useWeather() {
  const [state, setState] = useState<{ s: 'loading' | 'ok' | 'err'; r?: Reading; readAt?: string; stale?: boolean }>({ s: 'loading' })
  const [n, setN] = useState(0)
  useEffect(() => {
    let alive = true
    setState({ s: 'loading' })
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${CAIRO.lat}&longitude=${CAIRO.lng}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,precipitation&hourly=precipitation&past_hours=1&forecast_hours=1&timezone=UTC`
    // One retry with a short delay: a burst from the monitor's own request can make this
    // fail transiently, and an error state on the front card is worse than a 1 s wait.
    const get = (attempt: number): Promise<Response> =>
      fetch(url).then((r) => (r.ok ? r : attempt < 1
        ? new Promise((res) => setTimeout(res, 1200)).then(() => get(attempt + 1))
        : Promise.reject(new Error(String(r.status)))))
    get(0)
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return
        const next = {
          temp: j.current.temperature_2m,
          hum: j.current.relative_humidity_2m,
          wind: j.current.wind_speed_10m,
          precip: j.current.precipitation,
          at: asUtc(j.current.time),
          intervalS: typeof j.current.interval === 'number' ? j.current.interval : 900,
        }
        try { localStorage.setItem('midex.read', JSON.stringify({ next, readAt: new Date().toISOString() })) } catch {}
        setState({
          s: 'ok',
          r: next,
          readAt: new Date().toISOString(),
        })
      })
      .catch(() => {
        if (!alive) return
        // Rate limit or network failure: show the last reading we actually took, with its own
        // timestamp, rather than an error card. Never invent a value to fill the gap.
        try {
          const c = JSON.parse(localStorage.getItem('midex.read') || 'null')
          // A saved reading is honest only while it is still recent: past two hours it is not
          // the current state of anything, so it expires and the honest error state takes over.
          if (c?.next && c.readAt && Date.now() - Date.parse(c.readAt) < 2 * 3600e3) {
            setState({ s: 'ok', r: c.next, readAt: c.readAt, stale: true }); return
          }
        } catch {}
        setState({ s: 'err' })
      })
    return () => { alive = false }
  }, [n])
  return { ...state, retry: () => setN((x) => x + 1) }
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => (new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'ar'))
  const t = T[lang]
  const w = useWeather()
  const h = new URLSearchParams(location.hash.replace(/^#/, ''))
  const basin = h.get('basin')
  const isMethod = h.get('page') === 'method'
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }, [lang])

  return (
    <div className="wrap">
      <header className="masthead">
        <div className="brand"><b>Midex</b><span>Seoul</span></div>
        <button className="lang" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{t.lang}</button>
      </header>

      <section className="hero hero-slim">
        <div>
          <p className="eyebrow">{t.eyebrow}</p>
          <h1>{t.h1}</h1>
          <p className="lede">{t.lede}</p>
        </div>
      </section>

      {isMethod ? <Method lang={lang} /> : basin ? <Basin name={basin} lang={lang} /> : <Monitor lang={lang} />}

      {!basin && !isMethod && <section className="reading-sec">
        <div className="panel panel-wide">
          <h2>{t.panel}</h2>
          {w.s === 'loading' && <p className="state">{t.loading}</p>}
          {w.s === 'err' && (
            <div>
              <p className="state"><strong style={{ color: 'var(--bone)' }}>{t.errTitle}</strong><br />{t.errBody}</p>
              <button className="lang" style={{ marginTop: 12 }} onClick={w.retry}>{t.retry}</button>
            </div>
          )}
          {w.s === 'ok' && w.r && (
            <>
              <div className="readings">
                <div className="reading"><span className="k">{t.temp}</span><span className="v">{w.r.temp}<small>°C</small></span></div>
                <div className="reading"><span className="k">{t.hum}</span><span className="v">{w.r.hum}<small>%</small></span></div>
                <div className="reading"><span className="k">{t.wind}</span><span className="v">{w.r.wind}<small>km/h</small></span></div>
                <div className="reading">
                  <span className="k">{t.rain} · {lang === 'ar' ? `آخر ${Math.round(w.r.intervalS / 60)} دقيقة` : `last ${Math.round(w.r.intervalS / 60)} min`}</span>
                  <span className="v">{w.r.precip}<small>mm</small></span>
                </div>
              </div>
              <div className="src">
                <span className="nw">{lang === 'ar' ? 'وقت النموذج' : 'model time'}: {stamp(w.r.at, lang)}</span>
                <span className="nw">{w.stale ? (lang === 'ar' ? 'آخر قراءة محفوظة' : 'last saved reading') : (lang === 'ar' ? 'قُرئ' : 'read')}: {stamp(w.readAt ?? new Date().toISOString(), lang)}{w.stale && w.readAt ? ` · ${agoWords(Date.now() - Date.parse(w.readAt), lang)}` : ''}</span>
                <span className="wrapok">{t.precipNote}</span>
                <span className="nw">30.0444°N · 31.2357°E</span>
              </div>
            </>
          )}
        </div>
      </section>}


      {!basin && !isMethod && <Transect lang={lang} />}

      <section className="truth">
        <h3>{t.truthTitle}</h3>
        <p>
          {t.truth.split(/(ema\.gov\.eg|mwri\.gov\.eg)/).map((part, i) =>
            part === 'ema.gov.eg' || part === 'mwri.gov.eg'
              ? <a key={i} href={`https://${part}`} target="_blank" rel="noreferrer">{part}</a>
              : <span key={i}>{part}</span>
          )}
        </p>
      </section>

      <footer className="foot">
        <a className="meth-link" href="#page=method">{lang === 'ar' ? 'الطريقة والحدود' : 'Method and limits'}</a><span>{t.footR}</span></footer>
    </div>
  )
}
