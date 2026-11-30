/**
 * The one way dates and times are shown to people: `Mon, Nov 30, 2026` and `9:34 PM`, in campus
 * (Asia/Manila) time. Written by hand rather than with `Intl` so the website, the server and the app
 * (`core/utils/display_format.dart`) print exactly the same text on every device. The Philippines has
 * no daylight saving time, so the offset is fixed.
 */

const CAMPUS_OFFSET_MS = 8 * 60 * 60 * 1000
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const PLAIN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** A `Date` whose UTC fields read as the campus wall clock, or null when the value is not a date. */
function campusFields(value: string | number | Date): Date | null {
  if (typeof value === 'string') {
    const plain = PLAIN_DATE.exec(value)
    // A calendar date has no time zone: show the day that was written.
    if (plain) return new Date(Date.UTC(Number(plain[1]), Number(plain[2]) - 1, Number(plain[3])))
  }
  const instant = new Date(value).getTime()
  return Number.isNaN(instant) ? null : new Date(instant + CAMPUS_OFFSET_MS)
}

const asText = (value: string | number | Date) => (typeof value === 'string' ? value : '')

/** `Mon, Nov 30, 2026`. Pass `{ year: false }` where the year is obvious. */
export function formatDisplayDate(value: string | number | Date, options: { year?: boolean; weekday?: boolean } = {}): string {
  const date = campusFields(value)
  if (!date) return asText(value)
  const day = `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`
  const dated = options.year === false ? day : `${day}, ${date.getUTCFullYear()}`
  return options.weekday === false ? dated : `${WEEKDAYS[date.getUTCDay()]}, ${dated}`
}

function twelveHour(hours: number, minutes: number, seconds?: number): string {
  const tail = seconds === undefined ? '' : `:${String(seconds).padStart(2, '0')}`
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')}${tail} ${hours < 12 ? 'AM' : 'PM'}`
}

/** A stored class time such as `21:34` as `9:34 PM`. Anything else is returned unchanged. */
export function formatClockTime(time: string | undefined | null): string {
  if (!time) return ''
  const match = /^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(time.trim())
  return match ? twelveHour(Number(match[1]), Number(match[2])) : time
}

/** `9:34 PM – 10:34 PM` from two stored class times. */
export function formatTimeRange(start: string | undefined | null, end: string | undefined | null): string {
  return [formatClockTime(start), formatClockTime(end)].filter(Boolean).join(' – ')
}

/** The campus time of a moment (an ISO timestamp), such as `9:17 AM` or `9:17:05 AM`. */
export function formatTimeOfDay(value: string | number | Date, options: { seconds?: boolean } = {}): string {
  const date = campusFields(value)
  if (!date) return asText(value)
  return twelveHour(date.getUTCHours(), date.getUTCMinutes(), options.seconds ? date.getUTCSeconds() : undefined)
}

/** `Mon, Nov 30, 2026 · 9:34 PM` for a moment. */
export function formatDateTime(value: string | number | Date): string {
  if (!campusFields(value)) return asText(value)
  return `${formatDisplayDate(value)} · ${formatTimeOfDay(value)}`
}
