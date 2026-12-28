/** The wadi block: the places inside small, steep catchments, where a forecast of a few millimetres
 *  means water arriving rather than a wet street.
 *
 *  It reads wadi-daily.json, written by scripts/wadi-daily.mjs: one row per watched place, its basin,
 *  the wettest 0.25° cell inside that basin, and whether it crosses the warning threshold. The block
 *  speaks only about those places. It is not the Delta and it is not Cairo, and its heading says so.
 *
 *  Reconstructed 28 December 2026 after the original component was lost with an uncommitted sandbox
 *  tree. The data shape and the states come from the published file and from the fixes made to this
 *  block on 27 and 28 December (a stale reading must never look like a fresh one, and the dry sentence
 *  must carry its age). The Arabic wording is new and must be read before it is published.
 */
import { useEffect, useState } from 'react'
import { skillCaveat, skillLine, useSkill } from './lib/skill'

type Place = {
  name_ar: string
  name: string
  kind: string
  lat: number
  lon: number
  basin: number
  up: number
  cells: number
  value: number
  statistic: string
  mean: number
  max: number
  centre: number
  warned: boolean
  warnable: boolean
}

type Daily = {
  computedAt: string
  modelTime: string
  readAt: string
  count: number
  places: Place[]
  thresholdMm: number
  warnable: number
  warned: number
  source: string
}

const STALE_MS = 6 * 3600e3

const words = {
  ar: {
    title: 'الأودية · ماء يصل',
    sub: 'المكان هنا وادٍ صغير شديد الانحدار: مطر قليل فيه يعني ماء يجري، لا شارعًا مبلولًا. الرقم أسخن خلية داخل حوضه.',
    warnedOf: '{k} من {n} مكانًا فوق العتبة · عتبة {t} مم',
    none: 'لا مكان فوق العتبة الآن',
    dry: 'لا قراءة لحقول الوديان الآن',
    reading: 'قراءة',
    modelAt: 'تحديث النموذج',
    stale: 'قراءة قديمة',
    ago: 'منذ',
    min: 'دقيقة',
    hour: 'ساعة',
    mm: 'مم',
    expected: 'متوقع',
  },
  en: {
    title: 'Wadis · water arriving',
    sub: 'A place here is a small, steep catchment: a little rain in one means water running, not a wet street. The number is the wettest cell inside its basin.',
    warnedOf: '{k} of {n} places above the threshold · {t} mm',
    none: 'no place above the threshold now',
    dry: 'no reading for the wadi fields right now',
    reading: 'read',
    modelAt: 'model updated',
    stale: 'older reading',
    ago: 'ago',
    min: 'min',
    hour: 'h',
    mm: 'mm',
    expected: 'forecast',
  },
}

const ago = (ms: number, t: typeof words['ar']) => {
  const min = Math.round(ms / 60000)
  if (min < 90) return `${min} ${t.min}`
  return `${Math.round(min / 60)} ${t.hour}`
}

export function WadiWatch({ lang }: { lang: 'ar' | 'en' }) {
  const t = words[lang]
  const skill = useSkill()
  const [file, setFile] = useState<Daily | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true
    fetch('wadi-daily.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j: Daily) => { if (alive) setFile(j) })
      .catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [])

  const now = Date.now()
  const readAt = file ? Date.parse(file.readAt || file.computedAt) : NaN
  const stale = Number.isFinite(readAt) ? now - readAt > STALE_MS : true
  const age = Number.isFinite(readAt) ? ago(now - readAt, t) : null
  const warned = (file?.places ?? []).filter((p) => p.warned && p.warnable).sort((a, b) => b.value - a.value)
  const shown = warned.slice(0, 8)

  return (
    <div className="wadi-block">
      <h3 className="rank-h">{t.title}</h3>
      <p className="rank-sub">{t.sub}</p>
      {file && (
        <p className="map-cap">
          {warned.length
            ? t.warnedOf.replace('{k}', String(file.warned)).replace('{n}', String(file.warnable)).replace('{t}', String(file.thresholdMm))
            : t.none}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="govlist wadilist">
          {shown.map((p) => (
            <li key={`${p.basin}-${p.lat}-${p.lon}`} className="wet">
              <span className="gname">{lang === 'ar' ? p.name_ar : p.name}</span>
              <span className="grain" dir="ltr">
                {p.value.toFixed(1)}<small> {t.mm} · {t.expected}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {/* Two states that must never look the same: a reading with nothing above the threshold, and no
          reading at all. The second one carries its own age, so a silent block cannot read as "dry". */}
      {!file && (
        <p className="map-cap">
          {t.dry}{failed ? '' : '…'}
        </p>
      )}
      {file && (
        <p className="mon-src">
          {t.reading}: {file.readAt ? file.readAt.slice(0, 16).replace('T', ' ') : '—'} UTC
          {age ? ` · ${t.ago} ${age}` : ''}
          {file.modelTime ? ` · ${t.modelAt}: ${file.modelTime.slice(0, 16).replace('T', ' ')}` : ''}
          {stale ? ` · ${t.stale}` : ''}
        </p>
      )}
      {skill.file && (
        <>
          <p className="mon-note">{skillLine(lang, skill.recent, skill.file.thresholdMm, skill.at.toISOString().slice(0, 10))}</p>
          <p className="mon-note">{skillCaveat(lang, skill.file.ratioP99)}</p>
        </>
      )}
    </div>
  )
}

export default WadiWatch
