import {
  QR_TIMING_DEFAULTS,
  assertInPersonTimingAllowed,
  assertOnlineTimingAllowed,
  qrTimingFromRows,
} from './qr-timing-policy'

describe('QR timing policy', () => {
  it('uses the handbook defaults when nothing is set', () => {
    expect(qrTimingFromRows([])).toEqual(QR_TIMING_DEFAULTS)
  })

  it('reads and clamps the school values', () => {
    expect(
      qrTimingFromRows([
        { key: 'qr_timing_locked', value: 'true' },
        { key: 'default_qr_validity_minutes', value: '10' },
        { key: 'default_grace_period_minutes', value: '99' },
        { key: 'default_online_checkpoint_minutes', value: 'abc' },
        { key: 'default_online_start_grace_minutes', value: '5' },
      ]),
    ).toEqual({ locked: true, validityMinutes: 10, graceMinutes: 60, onlineMinutes: 10, onlineGraceMinutes: 5 })
  })

  it('lets professors pick their own timing while unlocked', () => {
    expect(() => assertInPersonTimingAllowed(QR_TIMING_DEFAULTS, 3, 0)).not.toThrow()
    expect(() => assertOnlineTimingAllowed(QR_TIMING_DEFAULTS, 'start', 120, 5)).not.toThrow()
  })

  it('refuses other timing while locked', () => {
    const locked = { ...QR_TIMING_DEFAULTS, locked: true }
    expect(() => assertInPersonTimingAllowed(locked, 15, 15)).not.toThrow()
    expect(() => assertInPersonTimingAllowed(locked, 10, 15)).toThrow(/school sets the QR timing/)
    expect(() => assertOnlineTimingAllowed(locked, 'start', 600, 0)).not.toThrow()
    expect(() => assertOnlineTimingAllowed(locked, 'end', 600, 0)).not.toThrow()
    expect(() => assertOnlineTimingAllowed(locked, 'start', 600, 5)).toThrow(/school sets the QR timing/)
    expect(() => assertOnlineTimingAllowed(locked, 'end', 300, 0)).toThrow(/school sets the QR timing/)
  })
})
