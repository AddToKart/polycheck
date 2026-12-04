import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { PinStory } from './RadarPin'
import type { RadarPin } from './radar-data'

const pin = (overrides: Partial<RadarPin>): RadarPin => ({
  key: 'p1',
  studentId: 'stu-1',
  studentName: 'Ana Reyes',
  studentNumber: '2023-0001',
  latitude: 14.87,
  longitude: 121,
  distanceMeters: 160,
  outsideMeters: 110,
  denied: true,
  reason: 'outside_geofence',
  timestamp: '2026-12-05T01:00:00.000Z',
  source: 'attempt',
  state: 'outside',
  ...overrides,
})

afterEach(cleanup)

describe('PinStory', () => {
  it('says a refused dot is only a rough position', () => {
    render(<PinStory pin={pin({})} />)
    expect(screen.getByTestId('radar-approximate-note')).toHaveTextContent(/approximate position/i)
  })

  it('says nothing of the kind for an accepted check-in', () => {
    render(<PinStory pin={pin({ denied: false, reason: null, state: 'on_time', outsideMeters: null, distanceMeters: 10 })} />)
    expect(screen.queryByTestId('radar-approximate-note')).toBeNull()
  })
})
