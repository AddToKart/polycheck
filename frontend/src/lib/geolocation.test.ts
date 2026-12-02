import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { acquirePosition, LocationError, locationFailureMessage } from './geolocation'

type Success = (position: GeolocationPosition) => void
type Failure = (error: GeolocationPositionError) => void

const fix = (accuracy: number, timestamp = Date.now()) =>
  ({ coords: { latitude: 14.87, longitude: 120.99, accuracy }, timestamp }) as GeolocationPosition
const error = (code: number) => ({ code, message: '' }) as GeolocationPositionError

/** A fake browser geolocation whose answers the test controls. */
function fakeGeo() {
  const calls: Array<{ ok: Success; bad: Failure; options: PositionOptions }> = []
  const watches: Array<{ ok: Success; bad: Failure }> = []
  return {
    calls,
    watches,
    cleared: [] as number[],
    getCurrentPosition: (ok: Success, bad: Failure, options: PositionOptions) => void calls.push({ ok, bad, options }),
    watchPosition(ok: Success, bad: Failure) {
      watches.push({ ok, bad })
      return watches.length
    },
    clearWatch(id: number) {
      this.cleared.push(id)
    },
  }
}

describe('acquirePosition', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('asks for a coarse fix, a high-accuracy fix and a watch, and stops on the first good fix', async () => {
    const geo = fakeGeo()
    const result = acquirePosition({}, geo as never)
    expect(geo.calls.map((call) => call.options.enableHighAccuracy)).toEqual([false, true])
    expect(geo.watches).toHaveLength(1)

    geo.watches[0]!.ok(fix(18))
    await expect(result).resolves.toMatchObject({ coords: { accuracy: 18 } })
    expect(geo.cleared).toEqual([1])
  })

  it('keeps waiting for a better fix instead of settling for the first rough one', async () => {
    const geo = fakeGeo()
    const progress: string[] = []
    const result = acquirePosition({ onProgress: (text) => progress.push(text) }, geo as never)

    geo.calls[0]!.ok(fix(220))
    expect(progress.at(-1)).toContain('220')
    geo.watches[0]!.ok(fix(35))
    await expect(result).resolves.toMatchObject({ coords: { accuracy: 35 } })
  })

  it('takes an acceptable fix after the soft wait without waiting for the full time', async () => {
    const geo = fakeGeo()
    const result = acquirePosition({ softWaitMs: 15_000, totalMs: 45_000 }, geo as never)
    geo.calls[0]!.ok(fix(300))
    await vi.advanceTimersByTimeAsync(15_000)
    await expect(result).resolves.toMatchObject({ coords: { accuracy: 300 } })
  })

  it('never sends a fix that is too imprecise, and says how far off it was', async () => {
    const geo = fakeGeo()
    const result = acquirePosition({ totalMs: 45_000 }, geo as never)
    const settled = result.catch((cause) => cause)
    geo.calls[0]!.ok(fix(900))
    await vi.advanceTimersByTimeAsync(45_000)
    const cause = (await settled) as LocationError
    expect(cause).toBeInstanceOf(LocationError)
    expect(cause.reason).toBe('imprecise')
    expect(cause.accuracyMeters).toBe(900)
    expect(locationFailureMessage(cause)).toContain('about 900 m')
  })

  it('stops at once when the permission is denied', async () => {
    const geo = fakeGeo()
    const result = acquirePosition({}, geo as never)
    geo.calls[1]!.bad(error(1))
    await expect(result).rejects.toMatchObject({ reason: 'denied' })
    expect(locationFailureMessage(new LocationError('denied', ''))).toContain('lock icon')
  })

  it.each([
    [3, 'timeout'],
    [2, 'unavailable'],
  ])('reports error code %i as %s when no fix ever arrives', async (code, reason) => {
    const geo = fakeGeo()
    const result = acquirePosition({ totalMs: 45_000 }, geo as never)
    const settled = result.catch((cause) => cause)
    geo.calls[1]!.bad(error(code))
    await vi.advanceTimersByTimeAsync(45_000)
    await expect(settled).resolves.toMatchObject({ reason })
  })

  it('works with a browser that has no watch', async () => {
    const geo = fakeGeo() as Record<string, unknown>
    delete geo.watchPosition
    delete geo.clearWatch
    const result = acquirePosition({}, geo as never)
    ;(geo.calls as Array<{ ok: Success }>)[1]!.ok(fix(25))
    await expect(result).resolves.toMatchObject({ coords: { accuracy: 25 } })
  })

  it('says so when the browser cannot share a location at all', async () => {
    await expect(acquirePosition({}, undefined)).rejects.toMatchObject({ reason: 'unsupported' })
  })

  it('uses plain words in every failure message', () => {
    for (const reason of ['denied', 'imprecise', 'timeout', 'unavailable', 'unsupported'] as const) {
      const text = locationFailureMessage(new LocationError(reason, '', 120))
      expect(text).not.toMatch(/geolocation|PERMISSION|POSITION_UNAVAILABLE/i)
    }
  })
})
