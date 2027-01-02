/** `YYYY-MM-DD` that is a real calendar day: 2026-02-30 is not, and 2028-02-29 is. */
export function isCalendarDate(text: unknown): boolean {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return false
  }
  const [year, month, day] = text.split('-').map(Number) as [number, number, number]
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** The UTC day after a `YYYY-MM-DD` day. */
export function nextDay(day: string): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

/** Whether two `YYYY-MM-DD` days are real ones that make a period, the first not after the last. */
export function isPeriod(start: unknown, end: unknown): boolean {
  return isCalendarDate(start) && isCalendarDate(end) && String(start) <= String(end)
}
