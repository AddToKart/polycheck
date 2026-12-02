/**
 * Getting a phone's position for a check-in. One request for a high-accuracy fix often fails indoors or without
 * internet ("Unable to determine your location"), so this asks several ways at once and keeps the best answer:
 *
 * - a quick coarse fix (network location), so there is always something to fall back on;
 * - a high-accuracy fix, and a watch that keeps improving it;
 * - it stops early on the first fix that is accurate enough, and otherwise takes the best fix it has once the
 *   waiting time is used up.
 *
 * A fix that is too imprecise for the class area is never sent as if it were fine: the student is told what to
 * do instead.
 */

export type LocationFailure = 'denied' | 'unavailable' | 'timeout' | 'imprecise' | 'unsupported'

export class LocationError extends Error {
  constructor(
    readonly reason: LocationFailure,
    message: string,
    /** For `imprecise`: the best accuracy we got, in metres. */
    readonly accuracyMeters?: number,
  ) {
    super(message)
    this.name = 'LocationError'
  }
}

export interface AcquirePositionOptions {
  /** Stop as soon as a fix is this accurate. */
  goodEnoughMeters?: number
  /** The least accurate fix worth sending. The server accepts up to 500 m from a browser. */
  maxAcceptableMeters?: number
  /** After this long, an acceptable fix is taken without waiting for a better one. */
  softWaitMs?: number
  /** Give up after this long. A phone without internet can need most of a minute for its first GPS fix. */
  totalMs?: number
  onProgress?: (status: string) => void
}

type GeolocationLike = Pick<Geolocation, 'getCurrentPosition'> & Partial<Pick<Geolocation, 'watchPosition' | 'clearWatch'>>

const PERMISSION_DENIED = 1
const TIMEOUT = 3

export function locationFailureMessage(error: unknown): string {
  if (error instanceof LocationError) {
    switch (error.reason) {
      case 'denied':
        return 'Location is blocked for this site. Tap the lock icon next to the address, allow Location, then try again.'
      case 'imprecise':
        return `Your phone’s location is not precise enough yet (about ${Math.round(error.accuracyMeters ?? 0)} m off). Go near a window or outside, wait a few seconds, then try again.`
      case 'timeout':
        return 'Your phone took too long to find its location. Make sure Location (GPS) is turned on, go near a window or outside, then try again.'
      case 'unsupported':
        return 'This browser cannot share your location. Use the PolyCheck app, or try another browser.'
      default:
        return 'Your phone could not find its location. Make sure Location (GPS) is turned on, go near a window or outside, then try again.'
    }
  }
  return 'Your phone could not find its location. Make sure Location (GPS) is turned on, then try again.'
}

export function acquirePosition(
  options: AcquirePositionOptions = {},
  geo: GeolocationLike | undefined = typeof navigator === 'undefined' ? undefined : navigator.geolocation,
): Promise<GeolocationPosition> {
  const { goodEnoughMeters = 50, maxAcceptableMeters = 500, softWaitMs = 15_000, totalMs = 45_000, onProgress } = options
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!geo) {
      reject(new LocationError('unsupported', 'Geolocation is not available in this browser.'))
      return
    }
    let best: GeolocationPosition | null = null
    let lastCode: number | null = null
    let settled = false
    let watchId: number | null = null
    const timers: ReturnType<typeof setTimeout>[] = []

    const finish = (action: () => void) => {
      if (settled) return
      settled = true
      for (const timer of timers) clearTimeout(timer)
      if (watchId !== null) geo.clearWatch?.(watchId)
      action()
    }

    const takeBest = (final: boolean) => {
      if (best && best.coords.accuracy <= maxAcceptableMeters) {
        const fix = best
        finish(() => resolve(fix))
        return
      }
      if (!final) return
      if (best) {
        const accuracy = best.coords.accuracy
        finish(() => reject(new LocationError('imprecise', 'The location is too imprecise.', accuracy)))
      } else {
        finish(() => reject(new LocationError(lastCode === TIMEOUT ? 'timeout' : 'unavailable', 'No location fix.')))
      }
    }

    const consider = (position: GeolocationPosition) => {
      if (settled) return
      if (!best || position.coords.accuracy < best.coords.accuracy) best = position
      if (best.coords.accuracy <= goodEnoughMeters) {
        takeBest(true)
        return
      }
      onProgress?.(`Improving GPS accuracy (about ${Math.round(best.coords.accuracy)} m)…`)
    }

    const fail = (error: GeolocationPositionError) => {
      if (error.code === PERMISSION_DENIED) {
        finish(() => reject(new LocationError('denied', 'Location permission was denied.')))
        return
      }
      lastCode = error.code
    }

    timers.push(setTimeout(() => takeBest(false), softWaitMs))
    timers.push(setTimeout(() => takeBest(true), totalMs))

    // A coarse fix first: it is quick, and it is something to fall back on if the GPS never settles.
    geo.getCurrentPosition(consider, fail, { enableHighAccuracy: false, timeout: 10_000, maximumAge: 15_000 })
    // Then the real thing, plus a watch that keeps improving it.
    geo.getCurrentPosition(consider, fail, { enableHighAccuracy: true, timeout: totalMs, maximumAge: 0 })
    if (geo.watchPosition) {
      watchId = geo.watchPosition(consider, fail, { enableHighAccuracy: true, timeout: totalMs, maximumAge: 0 })
    }
  })
}
