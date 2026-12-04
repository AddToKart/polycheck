import { describe, expect, it } from 'vitest'
import { haversineDistance } from './haversine'
import { approximateRefusedPosition, compassDirection } from './refused-location'

const center = { latitude: 14.8697, longitude: 120.9991 }

describe('approximateRefusedPosition', () => {
  it('keeps the true distance but not the exact spot', () => {
    // About 124 m away, a little east of north-east.
    const exact = { latitude: 14.87045, longitude: 121.00008 }
    const distance = haversineDistance(center.latitude, center.longitude, exact.latitude, exact.longitude)
    const shown = approximateRefusedPosition(center, exact, distance)
    expect(shown.latitude).not.toBeNull()
    const shownDistance = haversineDistance(center.latitude, center.longitude, shown.latitude!, shown.longitude!)
    expect(Math.abs(shownDistance - distance)).toBeLessThan(0.5)
    expect(shown.latitude).not.toBeCloseTo(exact.latitude, 6)
  })

  it('maps every reading in the same direction to the same spot', () => {
    const a = approximateRefusedPosition(center, { latitude: 14.8706, longitude: 120.9992 }, 100)
    const b = approximateRefusedPosition(center, { latitude: 14.8706, longitude: 120.9993 }, 100)
    expect(a).toEqual(b)
  })

  it('uses the given distance, so a dot outside stays outside', () => {
    const shown = approximateRefusedPosition(center, { latitude: 14.8697, longitude: 121.001 }, 300)
    const shownDistance = haversineDistance(center.latitude, center.longitude, shown.latitude!, shown.longitude!)
    expect(Math.round(shownDistance)).toBe(300)
  })

  it('draws nothing without a class area or a reading', () => {
    expect(approximateRefusedPosition(null, center, 10)).toEqual({ latitude: null, longitude: null })
    expect(approximateRefusedPosition(center, { latitude: null, longitude: null }, 10)).toEqual({ latitude: null, longitude: null })
  })
})

describe('compassDirection', () => {
  it('names the nearest of eight directions', () => {
    expect(compassDirection(center, { latitude: 14.871, longitude: 120.9991 })).toBe('north')
    expect(compassDirection(center, { latitude: 14.8697, longitude: 120.997 })).toBe('west')
    expect(compassDirection(center, { latitude: 14.868, longitude: 121.001 })).toBe('south-east')
  })
})
