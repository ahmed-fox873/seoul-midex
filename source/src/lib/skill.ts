/** The warning's measured skill, in one place.
 *
 *  wadi-skill.json is written by scripts/wadi-skill.mjs: for each of the twelve watched basins it
 *  counts the days the warning would have fired and the days rain was observed, over two windows, and
 *  the numbers below are read straight from that file. Nothing here recomputes a statistic; this
 *  module only formats what the file measured, so the legend, the wadi block and the method page can
 *  never print three different numbers for one measurement.
 *
 *  Reconstructed 28 December 2026 after the original module was lost with an uncommitted sandbox
 *  tree. The numbers and the shape come from the published file and from the pages that consume it;
 *  the Arabic wording is new and must be read before it is published.
 */
import { useEffect, useState } from 'react'

export type SkillWindow = {
  days: string[]
  basinDays: number
  events: number
  warned: number
  pod: number
  far: number
  csi: number
}

export type SkillFile = {
  computedAt: string
  statistic: string
  statisticNote: string
  thresholdMm: number
  basins: number
  cellsPerBasin: number
  ratioP99: number
  windows: { recent: SkillWindow; older?: SkillWindow }
}

export type Skill = {
  file: SkillFile | null
  recent: SkillWindow | null
  older: SkillWindow | null
  at: Date
  stale: boolean
}

const EMPTY: Skill = { file: null, recent: null, older: null, at: new Date(0), stale: true }

/** A share as a whole percent, in the reader's numerals: 0.4074 reads 41%. */
export function pct1(v: number | null | undefined, lang: 'ar' | 'en'): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—'
  return `${Math.round(v * 100)}${lang === 'ar' ? '٪' : '%'}`
}

/** The one line that says what the warning is worth, with its window inside it. */
export function skillLine(lang: 'ar' | 'en', w: SkillWindow | null, thresholdMm: number, computedDate: string): string {
  if (!w) return lang === 'ar' ? 'لا قياس للمهارة بعد' : 'no skill measurement yet'
  const pod = pct1(w.pod, lang)
  const far = pct1(w.far, lang)
  const win = `${w.days[0]} → ${w.days[1]}`
  if (lang === 'ar') {
    return `عتبة ${thresholdMm} مم أصابت ${pod} من ${w.events} حادثة، وأنذرت كاذبًا ${far}، في نافذة ${win} (${w.basinDays} يوم-حوض)`
  }
  return `at ${thresholdMm} mm the warning caught ${pod} of ${w.events} events and raised ${far} false alarms, over ${win} (${w.basinDays} basin-days)`
}

/** The limit that is still true: the forecast's own peak against the observed one. */
export function skillCaveat(lang: 'ar' | 'en', ratioP99: number | null | undefined): string {
  const r = ratioP99 === null || ratioP99 === undefined ? null : Math.round(ratioP99 * 100)
  if (r === null) return lang === 'ar' ? 'لم يُقس أعلى قيمة في التوقع مقابل المرصود بعد.' : 'The forecast peak has not been measured against the observed one yet.'
  if (lang === 'ar') return `أعلى قيمة في التوقع ${r}٪ من أعلى قيمة مرصودة، فالتنبيه يقرأ أقلّ من الحقيقة.`
  return `The forecast peak is ${r}% of the observed peak, so the warning under-reads.`
}

const STALE_DAYS = 30

export function useSkill(): Skill {
  const [skill, setSkill] = useState<Skill>(EMPTY)
  useEffect(() => {
    let alive = true
    fetch('wadi-skill.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: SkillFile | null) => {
        if (!alive || !j) return
        const at = new Date(j.computedAt)
        setSkill({
          file: j,
          recent: j.windows?.recent ?? null,
          older: j.windows?.older ?? null,
          at: Number.isNaN(at.getTime()) ? new Date(0) : at,
          stale: Date.now() - at.getTime() > STALE_DAYS * 864e5,
        })
      })
      .catch(() => { /* no file, no numbers: the callers print a dash, never a stale figure */ })
    return () => { alive = false }
  }, [])
  return skill
}
