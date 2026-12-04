import { describe, expect, it } from 'vitest'
import {
  ONLINE_CHECKPOINT_MINUTE_CHOICES,
  ONLINE_START_GRACE_MINUTE_CHOICES,
  QR_GRACE_MINUTE_CHOICES,
  QR_VALIDITY_MINUTE_CHOICES,
  minuteChoiceLabel,
  nearestMinuteChoice,
} from './qr-timing'

describe('QR timing choices', () => {
  it('stay inside what the server accepts', () => {
    expect(Math.min(...QR_VALIDITY_MINUTE_CHOICES)).toBeGreaterThanOrEqual(1)
    expect(Math.max(...QR_VALIDITY_MINUTE_CHOICES)).toBeLessThanOrEqual(15)
    expect(Math.max(...QR_GRACE_MINUTE_CHOICES)).toBeLessThanOrEqual(60)
    expect(Math.min(...ONLINE_CHECKPOINT_MINUTE_CHOICES) * 60).toBeGreaterThanOrEqual(60)
    expect(Math.max(...ONLINE_CHECKPOINT_MINUTE_CHOICES) * 60).toBeLessThanOrEqual(3600)
    expect(ONLINE_START_GRACE_MINUTE_CHOICES[0]).toBe(0)
  })

  it('labels no grace as None and picks the nearest offered choice', () => {
    expect(minuteChoiceLabel(0)).toBe('None')
    expect(minuteChoiceLabel(10)).toBe('10 min')
    expect(nearestMinuteChoice(1.5, ONLINE_CHECKPOINT_MINUTE_CHOICES)).toBe(1)
    expect(nearestMinuteChoice(12, ONLINE_CHECKPOINT_MINUTE_CHOICES)).toBe(10)
    expect(nearestMinuteChoice(90, QR_GRACE_MINUTE_CHOICES)).toBe(60)
  })
})
