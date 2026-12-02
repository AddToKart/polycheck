import { roomStatusAt, timesOverlap, type BookingRow } from './room-bookings'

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
  it('shows a class listed now as scheduled until it starts', () => {
    expect(roomStatusAt([booking()], '09:30').status).toBe('reserved')
  })

  // The bug this replaces: attendance closes after minutes, and the room used to show free for the rest
  // of a three-hour class.
  it('stays occupied after attendance closed, until the scheduled end', () => {
    const closed = booking({ ...started, isActive: false })
    expect(roomStatusAt([closed], '11:59').status).toBe('occupied')
    expect(roomStatusAt([closed], '12:00').status).toBe('available')
  })

  // Rooms are monitored, not reserved: whatever else the old columns say, a listed class is shown.
  it('ignores the old reservation columns', () => {
    expect(roomStatusAt([booking({ ...started, roomReserved: false })], '10:00').status).toBe('occupied')
    expect(roomStatusAt([booking({ roomReserved: false })], '10:00').status).toBe('reserved')
    expect(roomStatusAt([booking({ roomReleasedAt: new Date() })], '10:00').status).toBe('reserved')
  })

  it('never reports a booking as reserved or released', () => {
    const { current } = roomStatusAt([booking()], '10:00')
    expect(current).toMatchObject({ reserved: false, released: false })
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

  it('shows when a free room is next scheduled', () => {
    const result = roomStatusAt([booking({ startTime: '13:00', endTime: '14:00' })], '09:00')
    expect(result).toMatchObject({ status: 'available', current: null, next: { startTime: '13:00' } })
  })

  it('treats back-to-back times as separate', () => {
    expect(timesOverlap({ startTime: '09:00', endTime: '10:30' }, { startTime: '10:30', endTime: '12:00' })).toBe(false)
    expect(timesOverlap({ startTime: '09:00', endTime: '10:31' }, { startTime: '10:30', endTime: '12:00' })).toBe(true)
  })
})
