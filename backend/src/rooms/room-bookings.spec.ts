import { holdsRoom, roomStatusAt, timesOverlap, type BookingRow } from './room-bookings'

function booking(overrides: Partial<BookingRow> = {}): BookingRow {
  return {
    id: 'sess-1',
    roomId: 'room-1',
    room: 'CCIS Lab 1',
    date: '2099-03-02',
    startTime: '09:00',
    endTime: '12:00',
    isActive: false,
    autoEndAt: null,
    startQrGeneratedAt: null,
    hostStartedAt: null,
    roomReserved: true,
    roomReleasedAt: null,
    sectionId: 'sec-1',
    section: {
      section: '3-1',
      course: 'BSIT',
      teacher: { fullName: 'Prof. A' },
      subject: { name: 'Software Engineering' },
    },
    ...overrides,
  }
}

const started = { autoEndAt: new Date('2099-03-02T01:25:00Z') }

describe('room status', () => {
  it('is reserved during the booked time until the class starts', () => {
    expect(roomStatusAt([booking()], '09:30').status).toBe('reserved')
  })

  // The bug this replaces: attendance closes after minutes, and the room used to show free for the rest
  // of a three-hour class.
  it('stays occupied after attendance closed, until the scheduled end', () => {
    const closed = booking({ ...started, isActive: false })
    expect(roomStatusAt([closed], '11:59').status).toBe('occupied')
    expect(roomStatusAt([closed], '12:00').status).toBe('available')
  })

  it('is occupied by a started class even when it did not reserve the room', () => {
    expect(roomStatusAt([booking({ ...started, roomReserved: false })], '10:00').status).toBe('occupied')
  })

  it('is not held by an unreserved class that has not started', () => {
    expect(roomStatusAt([booking({ roomReserved: false })], '10:00').status).toBe('available')
  })

  it('is free once released', () => {
    const released = booking({ ...started, roomReleasedAt: new Date() })
    expect(roomStatusAt([released], '10:00')).toEqual({ status: 'available', current: null, next: null })
  })

  it('counts a class started early only while its attendance is open', () => {
    expect(roomStatusAt([booking({ ...started, isActive: true })], '08:30').status).toBe('occupied')
    expect(roomStatusAt([booking({ ...started, isActive: false })], '08:30').status).toBe('available')
    // At its time it counts again.
    expect(roomStatusAt([booking({ ...started, isActive: false })], '09:00').status).toBe('occupied')
  })

  it('names the next reservation, including one that starts as the current class ends', () => {
    const rows = [
      booking({ id: 'later', startTime: '13:00', endTime: '14:00' }),
      booking({ id: 'now', ...started }),
      booking({ id: 'next', startTime: '12:00', endTime: '13:00' }),
    ]
    const result = roomStatusAt(rows, '10:00')
    expect(result.current?.sessionId).toBe('now')
    expect(result.next?.sessionId).toBe('next')
  })

  it('shows when a free room is next reserved', () => {
    const result = roomStatusAt([booking({ startTime: '13:00', endTime: '14:00' })], '09:00')
    expect(result).toMatchObject({ status: 'available', current: null, next: { startTime: '13:00' } })
  })

  it('treats back-to-back times as separate', () => {
    expect(timesOverlap({ startTime: '09:00', endTime: '10:30' }, { startTime: '10:30', endTime: '12:00' })).toBe(false)
    expect(timesOverlap({ startTime: '09:00', endTime: '10:31' }, { startTime: '10:30', endTime: '12:00' })).toBe(true)
  })

  it('holds a room only while reserved and not released', () => {
    expect(holdsRoom({ roomReserved: true })).toBe(true)
    expect(holdsRoom({ roomReserved: false })).toBe(false)
    expect(holdsRoom({ roomReserved: true, roomReleasedAt: new Date() })).toBe(false)
  })
})
