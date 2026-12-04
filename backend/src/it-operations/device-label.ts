import type { ItSessionDeviceKind } from '@polycheck/shared'

/** The phone or computer system named in a user agent, or null when it cannot be told. */
function systemOf(ua: string): string | null {
  if (/Android/i.test(ua)) return 'Android'
  if (/iPhone|iPod/i.test(ua)) return 'iPhone'
  if (/iPad/i.test(ua)) return 'iPad'
  if (/CrOS/i.test(ua)) return 'ChromeOS'
  if (/Windows/i.test(ua)) return 'Windows'
  if (/Mac OS X|Macintosh/i.test(ua)) return 'Mac'
  if (/Linux/i.test(ua)) return 'Linux'
  return null
}

function browserOf(ua: string): string | null {
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge'
  if (/OPR\/|Opera/.test(ua)) return 'Opera'
  if (/SamsungBrowser\//.test(ua)) return 'Samsung Internet'
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox'
  if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'Safari'
  return null
}

/**
 * Plain description of the device behind a sign-in session, such as "Chrome on Windows" or "PolyCheck app on
 * Android". Read from the user agent the device sent, so it is a hint, not proof.
 */
export function describeDevice(userAgent: string | null | undefined, kind: ItSessionDeviceKind): string {
  const ua = (userAgent ?? '').trim()
  const system = ua ? systemOf(ua) : null
  if (kind === 'mobile' || /^Dart\//.test(ua) || /dart:io/.test(ua)) {
    return system && system !== 'Linux' ? `PolyCheck app on ${system}` : 'PolyCheck app'
  }
  const browser = ua ? browserOf(ua) : null
  if (browser && system) return `${browser} on ${system}`
  if (browser) return browser
  if (system) return `Browser on ${system}`
  return kind === 'web' ? 'Web browser' : 'Unknown device'
}
