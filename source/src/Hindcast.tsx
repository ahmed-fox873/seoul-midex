import data from './data/hindcast.json'
type Lang = 'ar' | 'en'

type Row = { name: string; peak_24h_mm: number; peak_end_utc: string; event_total_mm: number }

const T = {
  ar: {
    eyebrow: 'الاختبار',
    title: 'ماذا كان الموقع سيقول في أكتوبر 2016',
    lede: 'ما كان الموقع سيعرضه ليلة 27 أكتوبر 2016، وما حدث فعلًا.',
    more: 'التفاصيل والمصادر',
    town: 'المدينة', model: 'تقدير الشبكة 24 س', gauge: 'المقياس', verdict: 'الحكم', happened: 'ما حدث',
    quiet: 'هادئ', watch: 'منخفض', alert: 'مرتفع',
    hit: 'أصاب', miss: 'أخطأ', low: 'أقل من الواقع',
    missNote: 'رأس غارب: الشبكة أعطت 2.8 ملم، فكان الموقع سيعرض «هادئ» في الليلة التي غرقت فيها المدينة.',
    underNote: 'الغردقة: المقياس سجّل 51 ملم في 24 ساعة، والشبكة أعطت 32 ملم، أي أقل بنحو 37٪. الموقع كان سيعرض «مرتفع» عند عتبة 30 ملم، أي أنه كان سينبّه، لكن بقراءة أقل من الحقيقة.',
    src: 'المصدر: ERA5 عبر أرشيف Open-Meteo، شبكة بنحو 9 كم، ساعات كاملة، 25–29 أكتوبر 2016. المقياس: 51 ملم في الغردقة خلال 24 ساعة يوم 27 أكتوبر (أرقام المنظمة العالمية للأرصاد، كما وردت في تقرير ECHO الصادر في 31 أكتوبر 2016 وفي سجل 2016). غرق رأس غارب: احتجاجات السكان أمام موكب رئيس الوزراء، وتصريح الحكومة بأن المدينة كانت بلا فيضان خمسين عامًا.',
    legend: 'العتبات هي عتبات الصفحة نفسها: نصف مليمتر هادئ، 5 منخفض، 30 مرتفع. لا نضع حكمًا إلا حيث يوجد مصدر: الغردقة ورأس غارب. سفاجا والقصير ومرسى مطروح تُركت بلا حكم لأننا لم نتحقق من حدوث فيضان فيها.',
  },
  en: {
    eyebrow: 'The test',
    title: 'What the site would have said in October 2016',
    lede: 'What this screen would have shown on the night of 27 October 2016, and what happened.',
    more: 'Details and sources',
    town: 'Town', model: 'Grid 24 h', gauge: 'Gauge', verdict: 'What the site would have said', happened: 'What happened',
    quiet: 'Quiet', watch: 'Low', alert: 'High',
    hit: 'Hit', miss: 'Miss', low: 'Under-read',
    missNote: 'Ras Gharib: the grid gave 2.8 mm, so the site would have shown "quiet" on the night the town flooded.',
    underNote: 'Hurghada: the gauge recorded 51 mm in 24 hours; the grid gave 32 mm, about 37 percent low. The site would still have shown "high" at the 30 mm threshold, so it would have warned, but on a reading below the truth.',
    src: 'Source: ERA5 through the Open-Meteo archive, roughly 9 km grid, hourly, 25-29 October 2016. Gauge: 51 mm in 24 hours at Hurghada on 27 October 2016 (WMO figures, as reported in the ECHO Daily Flash of 31 October 2016 and in the 2016 record). Ras Gharib flooding: residents blocked the Prime Minister\'s convoy during his visit, and the government stated the town had been flood-free for fifty years.',
    legend: 'The thresholds are the page\'s own: 0.5 mm quiet, 5 low, 30 high. A verdict is given only where the record supports one: Hurghada and Ras Gharib. Safaga, Quseir and Marsa Matruh are left unassessed because we did not verify a flood there.',
  },
}

const AR: Record<string, string> = {
  'Ras Gharib': 'رأس غارب', Hurghada: 'الغردقة', Safaga: 'سفاجا', Quseir: 'القصير', 'Marsa Matruh': 'مرسى مطروح',
}
const nm = (n: string, lang: Lang) => (lang === 'ar' ? AR[n] ?? n : n)

const level = (mm: number, t: typeof T['ar']) => (mm >= 30 ? t.alert : mm >= 5 ? t.watch : t.quiet)

export default function Hindcast({ lang }: { lang: Lang }) {
  const t = T[lang as 'ar' | 'en']
  const rows = (data as Row[]).slice().sort((a, b) => b.peak_24h_mm - a.peak_24h_mm)
  // Only outcomes we can source are marked. Safaga, Quseir and Matruh stay unassessed rather
  // than being given a verdict the record does not support.
  const verdict = (r: Row) => {
    if (r.name === 'Ras Gharib') return { text: t.miss, cls: 'bad' }
    if (r.name === 'Hurghada') return { text: t.low, cls: 'warn' }
    return { text: '—', cls: 'dim' }
  }
  return (
    <section className="hind">
      <p className="eyebrow">{t.eyebrow}</p>
      <h2>{t.title}</h2>
      <p className="lede">{t.lede}</p>
      <table className="hind-table">
        <thead>
          <tr><th>{t.town}</th><th>{t.model}</th><th>{t.gauge}</th><th>{t.verdict}</th><th>{t.happened}</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td>{nm(r.name, lang as Lang)}</td>
              <td className="num"><span dir="ltr">{r.peak_24h_mm.toFixed(1)}<small> mm</small></span></td>
              <td className="num">{r.name === 'Hurghada' ? <span dir="ltr">51<small> mm</small></span> : <span className="dash">—</span>}</td>
              <td><span className={`lvl lvl-${level(r.peak_24h_mm, t)}`}>{level(r.peak_24h_mm, t)}</span></td>
              <td><span className={`vd vd-${verdict(r).cls}`}>{verdict(r).text}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hind-miss">{t.missNote}</p>
      <p className="mon-more"><a href="#page=method">{t.more}</a></p>
    </section>
  )
}
