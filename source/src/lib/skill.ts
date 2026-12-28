/** The warning's measured skill, read from wadi-skill.json.
 *
 *  Reconstructed 28 December 2026 after the original module was lost with an uncommitted sandbox
 *  tree. Every string and every number here is taken from the live bundle at build 487ece0, so the
 *  page keeps the words it has been reading; the file is the reference, not this comment. */
import { useEffect, useState } from 'react'

export type SkillWindow = { days: string[]; basinDays: number; events: number; warned: number; pod: number; far: number; csi: number }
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
export type Skill = { file: SkillFile | null; recent: SkillWindow | null; older: SkillWindow | null; at: Date; stale: boolean }

/** A share as a whole percent: 0.4074 reads 41٪. A missing value reads a dash, never a zero. */
export const pct1 = (v: number | null | undefined, lang: 'ar' | 'en'): string =>
  v === null || v === undefined ? '—' : `${Math.round(v * 100)}${lang === 'ar' ? '٪' : '%'}`

const day = (d: string) => d.slice(0, 10)

export function skillLine(lang: 'ar' | 'en', w: SkillWindow | null, thresholdMm: number, measured: string): string {
  if (!w) return ''
  return lang === 'ar'
    ? `الحد ${thresholdMm} مم · أصاب ${pct1(w.pod, 'ar')} من الحوادث · أنذر كاذبًا ${pct1(w.far, 'ar')} · نافذة ${day(w.days[0])} → ${day(w.days[1])} · قياس ${measured}`
    : `threshold ${thresholdMm} mm · caught ${pct1(w.pod, 'en')} of the events · false alarms ${pct1(w.far, 'en')} · window ${day(w.days[0])} → ${day(w.days[1])} · measured ${measured}`
}

export function skillCaveat(lang: 'ar' | 'en', ratioP99: number | null | undefined): string {
  const i = ratioP99 === null || ratioP99 === undefined ? null : Math.round(ratioP99 * 100)
  if (lang === 'ar') return i === null ? 'سقف التوقّع أقل من السقف المرصود، فالتحذير يميل إلى النقص' : `سقف التوقّع ${i}٪ من السقف المرصود، فالتحذير يميل إلى النقص`
  return i === null ? 'the forecast peak is below the observed peak, so the warning reads low' : `the forecast peak is ${i}% of the observed peak, so the warning reads low`
}

const STALE_MS = 31 * 864e5

export function useSkill(): Skill {
  const [file, setFile] = useState<SkillFile | null>(null)
  useEffect(() => {
    let alive = true
    fetch('wadi-skill.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: SkillFile | null) => { if (alive && j) setFile(j) })
      .catch(() => { /* no file, no numbers */ })
    return () => { alive = false }
  }, [])
  const at = file ? new Date(file.computedAt) : null
  const stale = at ? Date.now() - at.getTime() > STALE_MS : true
  return { file, recent: file?.windows.recent ?? null, older: file?.windows.older ?? null, at: at ?? new Date(0), stale }
}
