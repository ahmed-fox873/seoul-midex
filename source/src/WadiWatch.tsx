/** The wadi block: the places inside small, steep catchments, where a forecast of a few millimetres
 *  means water arriving rather than a wet street.
 *
 *  Reconstructed 28 December 2026 after the original component was lost with an uncommitted sandbox
 *  tree. The strings, the states and the markup below are taken from the live bundle at build
 *  487ece0, so the block keeps the words and the layout it already had. */
import { useEffect, useMemo, useState } from 'react'
import { skillCaveat, skillLine, useSkill } from './lib/skill'

type Place = {
  name_ar: string; name: string; kind: string; lat: number; lon: number; basin: number
  up: number; cells: number; value: number; statistic: string; mean: number | null
  max: number; centre: number; warned: boolean; warnable: boolean
}
type Daily = { computedAt: string; modelTime: string; readAt: string; count: number; places: Place[]; thresholdMm: number; warnable: number; warned: number; source: string }

const words = {
  ar: {
    head: 'الوديان · {n} مكانًا مراقبًا',
    sub: 'مطر الغد في الحوض الذي فوق المكان: أشدّ خلية فيه، لا متوسط الحوض ولا نقطة.',
    empty: 'لا قراءة لحقول الوديان الآن.',
    staleField: 'لا قراءة حديثة لحقول الوديان · آخر قراءة {a}',
    stale: 'قياس الدقة قديم · آخر قياس {d}',
    rest: '{n} مكانًا آخر مراقب ولا يُعرض',
    dry: 'لا مطر متوقع على أي من {n} مكانًا اليوم · لا تحذير',
    showList: 'القائمة',
    warn: 'تحذير',
    noMean: 'حوض أصغر من خلية',
  },
  en: {
    head: 'Wadis · {n} places watched',
    sub: 'Tomorrow’s rain over the catchment above the place: the heaviest cell in it, not the basin mean and not a point.',
    empty: 'No wadi field is available now.',
    staleField: 'No recent wadi field · last reading {a}',
    stale: 'The skill figure is stale · last measured {d}',
    rest: '{n} more places watched and not listed',
    dry: 'No rain expected at any of the {n} places today · no warning',
    showList: 'the list',
    warn: 'warning',
    noMean: 'basin smaller than a cell',
  },
}

const ago = (ms: number, lang: 'ar' | 'en') => {
  const m = Math.max(0, Math.round(ms / 6e4))
  const plural = (n: number, one: string, two: string, many: string) => (n === 1 ? one : n === 2 ? two : `${n} ${many}`)
  if (m < 2) return lang === 'ar' ? 'الآن' : 'just now'
  if (m < 60) return lang === 'ar' ? `قبل ${plural(m, 'دقيقة', 'دقيقتين', 'دقائق')}` : `${m} min ago`
  const h = Math.round(m / 60)
  return lang === 'ar' ? `قبل ${plural(h, 'ساعة', 'ساعتين', 'ساعات')}` : `${h} h ago`
}

export function WadiWatch({ lang }: { lang: 'ar' | 'en' }) {
  const t = words[lang]
  const [file, setFile] = useState<Daily | null>(null)
  const skill = useSkill()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    fetch('wadi-daily.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Daily) => { if (alive) setFile(j) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])

  const list = useMemo(() => {
    if (!file) return []
    const named = (p: Place) => (((lang === 'ar' ? p.name_ar || p.name : p.name || p.name_ar) || '').trim().length > 1)
    const sorted = file.places.filter(named).sort((a, b) => b.up - a.up)
    const warned = sorted.filter((p) => p.warned)
    const head = sorted.slice(0, 20)
    return [...warned.filter((p) => !head.includes(p)), ...head]
  }, [file, lang])

  if (failed || !file) return null

  const hours = (Date.now() - Date.parse(file.modelTime)) / 36e5
  const staleField = !Number.isFinite(hours) || hours > 12
  const at = skill.at
  const rest = Math.max(0, file.count - list.length)
  const rows = list.map((p) => (
    <li key={`${p.basin}-${p.name_ar || p.name}`} className={p.warned ? 'wet' : ''}>
      <span className="gname">{lang === 'ar' ? p.name_ar || p.name : p.name || p.name_ar}</span>
      <span className="grain" dir="ltr">
        {p.mean === null ? t.noMean : <>{p.mean.toFixed(1)}<small> mm{p.warned ? ` · ${t.warn}` : ''}</small></>}
      </span>
    </li>
  ))

  return (
    <section className="wadi">
      <h3 className="rank-h">{t.head.replace('{n}', String(file.count))}</h3>
      <p className="rank-sub">{t.sub}</p>
      {staleField && (
        <p className="state">{t.staleField.replace('{a}', Number.isFinite(hours) ? ago(Date.now() - Date.parse(file.modelTime), lang) : t.empty)}</p>
      )}
      {!staleField && file.warned === 0 && <p className="wadi-dry">{t.dry.replace('{n}', String(file.count))}</p>}
      {!staleField && file.warned === 0 && (
        <details className="wadi-more">
          <summary>{t.showList}</summary>
          <ul className="wadilist">{rows}</ul>
          {rest > 0 && <p className="map-cap">{t.rest.replace('{n}', String(rest))}</p>}
        </details>
      )}
      {!staleField && file.warned > 0 && (
        <details className="wadi-more" open>
          <summary>{t.showList}</summary>
          <ul className="wadilist">
            {list.map((p) => (
              <li key={`w-${p.basin}-${p.name_ar || p.name}`} className={p.warned ? 'wet' : ''}>
                <span className="gname">{lang === 'ar' ? p.name_ar || p.name : p.name || p.name_ar}</span>
                <span className="grain" dir="ltr">
                  {p.mean === null ? t.noMean : <>{p.mean.toFixed(1)}<small> mm{p.warned ? ` · ${t.warn}` : ''}</small></>}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {skill.recent && at && (
        <p className={`mk-cover${skill.stale ? ' stale' : ''}`}>{skillLine(lang, skill.recent, file.thresholdMm, at.toISOString().slice(0, 10))}</p>
      )}
      {skill.recent && at && <p className="mk-cover acc-caveat">{skillCaveat(lang, skill.file?.ratioP99 ?? null)}</p>}
      {skill.stale && at && <p className="mk-cover stale">{t.stale.replace('{d}', at.toISOString().slice(0, 10))}</p>}
    </section>
  )
}

export default WadiWatch
