import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import type { AttendanceRecord, ScanAttemptView, Session } from '@polycheck/shared'

const apiMock = vi.hoisted(() => ({ getScanAttempts: vi.fn() }))
vi.mock('@/lib/api-client', () => ({ api: apiMock }))
vi.mock('@/components/GeofenceCircle', () => ({ default: () => <div data-testid="geofence-circle" /> }))
vi.mock('@/components/ui/map', () => ({
  Map: ({ children }: { children?: ReactNode }) => <div data-testid="map">{children}</div>,
  MapMarker: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MarkerContent: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
  MarkerPopup: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}))

import CampusMap from './CampusMap'
import { pinStateOf } from './radar/radar-data'

const geofence = { latitude: 14.87, longitude: 120.999, radiusMeters: 50 }
const session = { id: 'sess-1', mode: 'in_person', geofence, isActive: true } as unknown as Session

const record = (id: string, status: string, extra: Partial<AttendanceRecord> = {}) =>
  ({
    id,
    sessionId: 'sess-1',
    sectionId: 'sec-1',
    studentId: id,
    studentName: id === 'ana' ? 'Reyes, Ana' : id === 'ben' ? 'Santos, Ben' : 'Cruz, Carla',
    status,
    timestamp: '2026-12-04T01:05:00.000Z',
    checkInTime: '2026-12-04T01:05:00.000Z',
    coordinates: { latitude: 14.87001, longitude: 120.99901 },
    ...extra,
  }) as unknown as AttendanceRecord

const attempt = (id: string, studentId: string, outcome: 'accepted' | 'denied', reason?: string, lat = 14.87001): ScanAttemptView =>
  ({
    id,
    studentId,
    studentName: studentId === 'ana' ? 'Reyes, Ana' : studentId === 'ben' ? 'Santos, Ben' : 'Cruz, Carla',
    outcome,
    denialReason: reason ?? null,
    timestamp: '2026-12-04T01:04:00.000Z',
    coordinates: { latitude: lat, longitude: 120.999 },
  }) as unknown as ScanAttemptView

describe('check-in map', () => {
  beforeEach(() => apiMock.getScanAttempts.mockReset())
  afterEach(cleanup)

  it('names each kind of dot', () => {
    expect(pinStateOf(false, null, 'late')).toBe('late')
    expect(pinStateOf(false, null, 'present')).toBe('on_time')
    expect(pinStateOf(true, 'outside_geofence')).toBe('outside')
    expect(pinStateOf(true, 'mocked_location')).toBe('fake_gps')
    expect(pinStateOf(true, 'qr_expired')).toBe('refused')
  })

  it('shows accepted check-ins and refused ones in red, with counts and the reasons', async () => {
    apiMock.getScanAttempts.mockResolvedValue([
      attempt('a1', 'ana', 'accepted'),
      attempt('a2', 'ben', 'denied', 'outside_geofence', 14.8715),
      attempt('a3', 'carla', 'denied', 'mocked_location'),
    ])
    render(
      <CampusMap
        session={session}
        records={[record('ana', 'late'), record('ben', 'pending', { checkInTime: undefined }), record('carla', 'pending', { checkInTime: undefined })]}
        isActive
        refreshLabel="Live"
      />,
    )
    const refused = await screen.findByTestId('map-refused-list')
    expect(refused).toHaveTextContent('Santos, Ben')
    expect(refused).toHaveTextContent('outside the class area')
    expect(refused).toHaveTextContent('Cruz, Carla')
    expect(refused).toHaveTextContent('fake-location app')

    const pins = screen.getAllByTestId('radar-pin')
    expect(pins.map((pin) => pin.getAttribute('data-state')).sort()).toEqual(['fake_gps', 'late', 'outside'])
    const counts = screen.getByTestId('map-counts')
    expect(within(counts).getByText('Late').nextSibling).toHaveTextContent('1')
    expect(within(counts).getByText('Fake GPS').nextSibling).toHaveTextContent('1')
    expect(screen.queryByText(/GYM|HRM/)).not.toBeInTheDocument()
  })
})
