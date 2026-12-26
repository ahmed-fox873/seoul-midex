import { useEffect, useState } from 'react'
import basinIds from './data/basins-eg-ids.json'
import centres from './data/basin-centres.json'
import basinNames from './data/basin-names.json'
import egyptShare from './data/basin-egypt-share.json'
import sinaiShare from './data/basin-sinai-share.json'
import { fetchPointRain } from './lib/places'
import { stamp } from './lib/time'

type Lang = 'ar' | 'en'
type Basin = { id: number; area: number }
type Centre = { id: number; lat: number; lon: number }
type Name = { id: number; name: string; ar: string; ar_t?: string; dist_km: number; via: string }
type Fact = { id: number; area: number; geom?: number; n: number; zmin?: number; zmax?: number; outlet?: [number, number]; path_km?: number }

const BASINS = (basinIds as unknown as { basins: Basin[] }).basins
const CENTRES = centres as unknown as Centre[]
const NAMES = new Map((basinNames as unknown as Name[]).map((n) => [n.id, n]))

/** One page for any of the 479 national basins, generated rather than written.
 *
 *  Weight: the geometry and the names are already in the bundle for the national map, so opening a
 *  basin costs one small file (`basin-facts.json`, 27 kB) and one weather request for that basin's
 *  single point. Nothing here adds to the national page.
 *
 *  What the page will not do: invent a number. A basin with fewer than three elevation samples has
 *  no elevation range; a basin with no published area says so; travel time is computed from the
 *  sampled path and is labelled as such, with the ±40% band the method page describes. */
const C = {
  ar: {
    back: 'رجوع إلى اللوحة',
    title: 'حوض',
    area: 'المساحة · HydroBASINS', relief: 'المدى الارتفاعي', path: 'المسار المقاس',
    travel: 'زمن وصول الماء لو أمطرت', pm: '±40٪', rain: 'متوسط 24+24 ساعة', points: 'نقاط القياس',
    read: 'وقت القراءة', outlet: 'أدنى نقطة مأخوذة', name: 'الاسم', from: 'أقرب سكن',
    noName: 'بلا اسم: لا سكن داخل الحوض ولا قريب منه.',
    sharedName: 'هذا الاسم يحمله حوض آخر أيضًا؛ الاسم اسم أقرب معلم، ولا يعني أن الاثنين حوض واحد.',
    noNameBorder: 'بلا اسم: حوض يعبر الحدود، ولا اسم مصري له في المصادر التي وصلنا إليها.',
    border: 'هذا الحوض يعبر الحدود: {p}٪ من مساحته داخل مصر، والباقي خارجها. مساحته الكاملة هي المعروضة.',
    sinaiBorder: 'هذا الحوض يمتد خارج سيناء: {p}٪ من مساحته داخل الجزيرة، والباقي خارجها. المعروض مساحته داخل سيناء.',
    areaOurs: 'المساحة · رسمنا نحن',
    geomOurs: 'رقمنا نحن، ولا رقم منشور لهذا الحوض',
    geomNoteOurs: 'هذه المساحة مقيسة من شكل رسمنا نحن من نموذج الارتفاع، لا من HydroBASINS: الجزيرة لا مضلع لها في أي مستوى من 4 إلى 9. لا رقم منشور لهذا الحوض بعينه، فلا يُقارن.',
    translit: 'الاسم باللاتينية — لا اسم عربي لهذا المكان في المصدر',
    geom: 'من الشكل نفسه', geomDiff: 'يفرق {p}٪ عن الرقم المنشور', geomOk: 'يطابق الرقم المنشور',
    geomNote: 'المساحة رقم HydroBASINS نفسه (SUB_AREA)، والرقم الثاني مقيس من شكل المضلع: اتفاقهما فحص اتساق لا قياس مستقل، لأن الاثنين من الحدود نفسها.',
    noRelief: 'لم تُقرأ ارتفاعات كافية لهذا الحوض بعد.',
    noPath: 'لم يُقس مسار هذا الحوض بعد، فلا يُعرض زمن وصول.',
    flat: 'سطح مستوٍ',
    dist: 'يبعد {d} كم عن أدنى نقطة في الحوض — الاسم اسم الحوض، وليس مكان وصول الماء.',
    note: 'حدود هذا الحوض من المستوى 7. الأحواض الخمسة المفصّلة (رأس غارب، الغردقة، سفاجة، القصير، مرسى مطروح) من المستوى 8، أي أصغر وأدق، فلا تقارن شكلًا بشكل.',
    noData: 'تعذّرت قراءة الشبكة الآن، ولا نعرض رقمًا قديمًا مكانها.',
    src: 'HydroBASINS v1.c · HydroSHEDS · CC BY 4.0 · الارتفاعات: AWS Terrain Tiles (SRTM 30 م) · تقاطع مع نموذج Open-Meteo على نقاط قليلة',
  },
  en: {
    back: 'Back to the screen',
    title: 'Basin',
    area: 'Area · HydroBASINS', relief: 'Elevation range', path: 'Measured path',
    travel: 'Water arrives if it rains', pm: '±40%', rain: 'mean of 24 + 24 h', points: 'Sample points',
    read: 'Reading time', outlet: 'Lowest sampled point', name: 'Name', from: 'Nearest settlement',
    noName: 'No name: no settlement inside the basin or near it.',
    sharedName: 'Another basin carries this name too. The name is the nearest mapped feature, and it does not mean the two are one basin.',
    noNameBorder: 'No name: the basin crosses the border, and the sources we reached carry no Egyptian name for it.',
    border: 'This basin crosses the border: {p}% of its area is in Egypt, the rest is outside. The area shown is the whole basin.',
    sinaiBorder: 'This basin extends beyond Sinai: {p}% of its area is inside the peninsula, the rest is outside it. The area shown is the part inside Sinai.',
    areaOurs: 'Area · our delineation',
    geomOurs: 'our own figure; no published one exists for this basin',
    geomNoteOurs: 'This area is measured from our own delineation of the elevation model, not from HydroBASINS: the peninsula has no polygon there at any level from 4 to 9. There is no published figure for this particular basin, so nothing is compared.',
    translit: 'Latin name — the source carries no Arabic form for this place',
    geom: 'Measured from the shape', geomDiff: '{p}% from the published figure', geomOk: 'matches the published figure',
    geomNote: 'The area is HydroBASINS\' own SUB_AREA; the second figure is measured from the polygon. Their agreement is a consistency check, not an independent measurement, because both come from the same boundary.',
    noRelief: 'Not enough elevation samples were read for this basin yet.',
    noPath: 'The flow path has not been measured for this basin yet, so no arrival time is shown.',
    flat: 'level surface',
    dist: '{d} km from the lowest point of the basin — the name names the basin, not where water arrives.',
    note: 'This basin is level 7. The five detailed wadis (Ras Gharib, Hurghada, Safaga, Quseir, Marsa Matruh) are level 8 — smaller and finer — so the two outlines are not comparable shape for shape.',
    noData: 'The grid could not be read just now, and no old number is shown in its place.',
    src: 'HydroBASINS v1.c · HydroSHEDS · CC BY 4.0 · Elevation: AWS Terrain Tiles (SRTM 30 m), cross-checked against the Open-Meteo model on a few points',
  },
}

const kirpich = (km: number, dz: number) => {
  const L = km * 1000
  const S = Math.max(dz / L, 1e-6)
  return 0.0195 * Math.pow(L, 0.77) * Math.pow(S, -0.385) // minutes
}

const isArabic = (s?: string) => !!s && /[\u0600-\u06FF]/.test(s) && !/[\u06D5\u06C1\u06CC\u06AF\u06A9\u067E\u0686\u0698\u06D2]/.test(s)

export default function BasinAny({ id, lang }: { id: number; lang: Lang }) {
  const t = C[lang]
  const basin = BASINS.find((b) => b.id === id)
  const name = NAMES.get(id)
  const share = (egyptShare as Record<string, number>)[String(id)]
  const sinShare = (sinaiShare as Record<string, number>)[String(id)]
  const ours = id >= 9000000000
  const [fact, setFact] = useState<Fact | null>(null)
  const [factsErr, setFactsErr] = useState(false)
  const [shape, setShape] = useState<[number, number][][] | null>(null)
  const [rain, setRain] = useState<{ mean: number; points: number; readAt: string } | null>(null)
  const [rainErr, setRainErr] = useState(false)

  useEffect(() => {
    let alive = true
    fetch('basin-facts.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((all: Fact[]) => { if (alive) setFact(all.find((f) => f.id === id) ?? null) })
      .catch(() => { if (alive) setFactsErr(true) })
    return () => { alive = false }
  }, [id])

  /* The national map carries the basin outline at 0.04° so the country layer stays light; at that
   *  resolution a lake reads as a triangle. The page fetches its own outline (~3 kB, one basin at a
   *  time) at 0.002°, and keeps the coarse ring on screen until it lands. */
  useEffect(() => {
    let alive = true
    setShape(null)
    const shard = String(Math.floor(id / 10) % 20).padStart(2, '0')
    fetch(`basin-outlines/s${shard}.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((o: Record<string, [number, number][][]>) => { if (alive && o[id]?.length) setShape(o[id]) })
      .catch(() => {})
    return () => { alive = false }
  }, [id])

  useEffect(() => {
    if (!basin) return
    let alive = true
    // The centre comes from the basin-centres file; the shape only if that has no entry.
    const c = CENTRES.find((x) => x.id === basin.id)
    const ring = shape?.[0]
    const lat = c ? c.lat : ring ? ring.reduce((a, p) => a + p[1] / ring.length, 0) : null
    const lon = c ? c.lon : ring ? ring.reduce((a, p) => a + p[0] / ring.length, 0) : null
    if (lat === null || lon === null) return
    fetchPointRain([{ lat, lon }])
      .then((r) => { if (alive) setRain({ mean: (r.rows[0].past + r.rows[0].next) / 2, points: 1, readAt: r.readAt }) })
      .catch(() => { if (alive) setRainErr(true) })
    return () => { alive = false }
  }, [id, shape, basin])

  if (!basin) {
    return (
      <section className="basin">
        <a className="back" href="#">{t.back}</a>
        <p className="meth-p">{lang === 'ar' ? 'لا يوجد حوض بهذا الرقم.' : 'No basin with that id.'}</p>
      </section>
    )
  }

  // The fine outline is one small shard (~3 kB) and it is the thing the page draws, so the page
  // waits for it rather than showing a coarse shape it would then replace.
  if (!shape) {
    return (
      <section className="basin">
        <a className="back" href="#">{t.back}</a>
        <p className="meth-p">{lang === 'ar' ? 'جارٍ رسم الحوض…' : 'Drawing the basin…'}</p>
      </section>
    )
  }
  const rings = shape
  const xs = rings.flat().map((p) => p[0]); const ys = rings.flat().map((p) => p[1])
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const k = Math.max(x1 - x0, y1 - y0)
  const d = rings.map((ring) => ring.map((p, i) => `${i ? 'L' : 'M'}${(((p[0] - x0) / k) * 100).toFixed(2)} ${(100 - ((p[1] - y0) / k) * 100).toFixed(2)}`).join(' ') + ' Z').join(' ')

  const hasRelief = fact && fact.n >= 3 && fact.zmax !== undefined && fact.zmin !== undefined
  const flat = hasRelief && fact!.zmax === fact!.zmin
  const tc = hasRelief && !flat && fact!.path_km ? kirpich(fact!.path_km!, fact!.zmax! - fact!.zmin!) : null

  return (
    <section className="basin">
      <a className="back" href="#">{t.back}</a>
      <p className="eyebrow">{t.title} · {ours ? 'MIDEX' : 'HydroBASINS'} {basin.id} · {t.points}: {fact?.n ?? '—'}</p>
      <h1>{name ? (lang === 'ar' && isArabic(name.ar) ? name.ar : name.name) : (lang === 'ar' ? 'حوض بلا اسم' : 'Unnamed basin')}</h1>
      {name && lang === 'ar' && !isArabic(name.ar) && <p className="eyebrow">{t.translit}</p>}

      <svg className="outline" viewBox="0 0 100 100" role="img" aria-label={String(basin.id)}>
        <path d={d} fillRule="evenodd" fill="rgba(99,179,208,.10)" stroke="#8FD3EA" strokeWidth="0.7" vectorEffect="non-scaling-stroke" />
      </svg>

      <dl className="facts">
        <div><dt>{ours ? t.areaOurs : t.area}</dt><dd>{basin.area.toLocaleString('en-US')} <small>km²</small></dd></div>
        <div><dt>{t.geom}</dt><dd>{fact?.geom ? <><span dir="ltr">{fact.geom.toLocaleString('en-US')} <small>km²</small></span>{' '}<small className="pm">{ours ? t.geomOurs : ((Math.abs(fact.geom - basin.area) / basin.area * 100) < 1 ? t.geomOk : t.geomDiff.replace('{p}', (Math.abs(fact.geom - basin.area) / basin.area * 100).toFixed(1)))}</small></> : '—'}</dd></div>
        <div><dt>{t.relief}</dt><dd>{hasRelief ? <span dir="ltr">{fact!.zmin === fact!.zmax ? <>{fact!.zmin} <small>m</small> <small className="pm">{t.flat}</small></> : <>{fact!.zmin}–{fact!.zmax} <small>m</small></>}</span> : <span className="dim">{t.noRelief}</span>}</dd></div>
        <div><dt>{t.path}</dt><dd>{fact?.path_km ? <span dir="ltr">{fact.path_km} <small>km</small></span> : <span className="dim">{hasRelief ? t.noPath : t.noRelief}</span>}</dd></div>
        <div><dt>{t.travel}</dt><dd>{flat ? <span className="dim">{t.flat}</span> : !fact?.path_km ? <span className="dim">{hasRelief ? t.noPath : t.noRelief}</span> : tc ? <><span dir="ltr">{(tc * 0.6 / 60).toFixed(1)}–{(tc * 1.4 / 60).toFixed(1)} <small>h</small></span><small className="pm">{t.pm}</small></> : <span className="dim">{t.noRelief}</span>}</dd></div>
        <div><dt>{t.rain}</dt><dd>{rainErr ? <span className="dim">{t.noData}</span> : rain ? <span dir="ltr">{rain.mean.toFixed(2)} <small>mm</small></span> : '…'}</dd></div>
        <div><dt>{t.outlet}</dt><dd>{fact?.outlet ? <span dir="ltr">{fact.outlet[0].toFixed(3)}°N · {fact.outlet[1].toFixed(3)}°E</span> : '—'}</dd></div>
        <div><dt>{t.read}</dt><dd>{rain ? stamp(rain.readAt, lang) : factsErr ? '—' : '…'}</dd></div>
      </dl>

      {share !== undefined && share < 100 && (
        <p className="basin-note">{t.border.replace('{p}', share < 1 ? share.toFixed(1) : String(Math.round(share)))}</p>
      )}
      {sinShare !== undefined && sinShare < 100 && (
        <p className="basin-note">{t.sinaiBorder.replace('{p}', sinShare.toFixed(1))}</p>
      )}
      <p className="basin-note">{name ? t.dist.replace('{d}', String(name.dist_km)) : (share !== undefined ? t.noNameBorder : t.noName)}</p>
      {!!(name as unknown as { shared?: boolean })?.shared && <p className="basin-note">{t.sharedName}</p>}
      <p className="basin-note">{ours ? t.geomNoteOurs : t.geomNote}</p>
      {!ours && <p className="basin-note">{t.note}</p>}
      <p className="mon-note">{t.src}</p>
    </section>
  )
}
