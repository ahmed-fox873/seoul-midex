const MONTHS = {
  ar: ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'],
  en: ['January','February','March','April','May','June','July','August','September','October','November','December'],
}
/** One formatter for every time in the interface: no ISO string reaches a reader,
 *  digits stay Latin, the month is written. */
export function stamp(iso: string, lang: 'ar' | 'en') {
  const d = new Date(iso)
  const dd = String(d.getUTCDate()).padStart(2, '0')
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${dd} ${MONTHS[lang][d.getUTCMonth()]} ${d.getUTCFullYear()} · ${hh}:${mm} UTC`
}

/** Age in words, because nobody subtracts timestamps. */
export function agoWords(ms: number, lang: 'ar' | 'en'): string {
  const m = Math.max(0, Math.round(ms / 60000))
  const ar = (n: number, one: string, two: string, many: string) => (n === 1 ? one : n === 2 ? two : `${n} ${many}`)
  if (m < 2) return lang === 'ar' ? 'الآن' : 'just now'
  if (m < 60) return lang === 'ar' ? `قبل ${ar(m, 'دقيقة', 'دقيقتين', 'دقائق')}` : `${m} min ago`
  const h = Math.round(m / 60)
  return lang === 'ar' ? `قبل ${ar(h, 'ساعة', 'ساعتين', 'ساعات')}` : `${h} h ago`
}
