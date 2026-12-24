import { useEffect, useState } from 'react'
import { Transect } from './Transect'
import { Monitor } from './Monitor'
import Basin from './Basin'
import Method from './Method'
import BasinAny from './BasinAny'

type Lang = 'ar' | 'en'

const T = {
  ar: {
    nav: 'MIDEX SEOUL',
    lang: 'English',
    eyebrow: 'سيول · مطر وتوقّع على مصر',
    h1: 'أين يتحول المطر إلى سيل',
    lede: 'أمطار مرصودة بالأقمار، وقراءة لكل محافظة، وتوقّع 24 ساعة قادمة لكل حوض وادٍ.',
    footL: 'كل رقم يحمل مصدره ووقت قراءته.',
    footR: 'بيانات الطقس: أوبن ميتيو وميت نرويج · رخصة CC BY 4.0',
  },
  en: {
    nav: 'MIDEX SEOUL',
    lang: 'العربية',
    eyebrow: 'Seoul · rain and forecast over Egypt',
    h1: 'Where rain becomes a flood',
    lede: 'Rain observed by satellite, a reading for every governorate, and a 24-hour forecast for every wadi catchment.',
    footL: 'Every number carries its source and the time it was read.',
    footR: 'Weather data: Open-Meteo and MET Norway · CC BY 4.0',
  },
}

/** The hash is the router, and reading it during render is not enough: a tap on a link changes
 *  location.hash without re-rendering, so every wadi link and «الطريقة والحدود» changed the
 *  address bar and rendered nothing (found on the live site, 24 Dec). This subscribes to the
 *  events a hash change produces — a tap, the back gesture, a hand-edited address — and returns
 *  the hash as state, so the view follows the URL instead of only starting from it. */
function useHash() {
  const [hash, setHash] = useState(() => location.hash)
  useEffect(() => {
    const sync = () => setHash(location.hash)
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    sync()
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [])
  return hash
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => (new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'ar'))
  const t = T[lang]
  const hash = useHash()
  const h = new URLSearchParams(hash.replace(/^#/, ''))
  const basin = h.get('basin')
  const isMethod = h.get('page') === 'method'
  const basinId = Number(h.get('b') || 0) || null
  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }, [lang])
  // A wadi is opened from a row part-way down the table, so without this the new page starts at
  // that scroll offset and its title is off-screen. Every route change starts at the top.
  useEffect(() => { window.scrollTo(0, 0) }, [hash])

  return (
    <div className="wrap">
      <header className="masthead">
        <div className="brand"><b>Midex</b><span>Seoul</span></div>
        <button className="lang" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{t.lang}</button>
      </header>

      {/* A basin page and the method page open with their own title. The national hero above them
          pushed what the reader came for below the fold at 344 px, so those routes get no hero. */}
      {!basin && !basinId && !isMethod && (
        <section className="hero hero-slim">
          <div>
            <p className="eyebrow">{t.eyebrow}</p>
            <h1>{t.h1}</h1>
            <p className="lede">{t.lede}</p>
          </div>
        </section>
      )}

      {isMethod ? <Method lang={lang} /> : basin ? <Basin name={basin} lang={lang} /> : basinId ? <BasinAny id={basinId} lang={lang} /> : <Monitor lang={lang} />}

      {!basin && !basinId && !isMethod && <Transect lang={lang} />}

      <footer className="foot">
        <a className="meth-link" href="#page=method">{lang === 'ar' ? 'الطريقة والحدود' : 'Method and limits'}</a><span>{t.footR}</span></footer>
    </div>
  )
}
