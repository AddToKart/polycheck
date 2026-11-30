import { attendanceEntry, countAttendance, hasOwnCheckIn, type SheetRecord } from './attendance-entry'

// 5:32 PM and 7:25 PM in Manila.
const SCANNED = new Date('2026-10-03T09:32:00Z')
const LEFT = new Date('2026-10-03T11:25:00Z')
// When the professor started the class: every student's row is created with this time.
const STARTED = new Date('2026-10-03T09:30:00Z')

const row = (changes: Partial<SheetRecord> = {}): SheetRecord => ({
  status: 'present',
  timestamp: STARTED,
  manuallySet: false,
  importId: null,
  deviceId: null,
  tokenSnapshot: null,
  checkInToken: null,
  checkOutToken: null,
  checkInTime: null,
  checkOutTime: null,
  acceptedScanAttemptId: null,
  checkInAttemptId: null,
  checkOutAttemptId: null,
  checkInAttempt: null,
  checkOutAttempt: null,
  ...changes,
})

const scanned = (changes: Partial<SheetRecord> = {}) =>
  row({
    timestamp: SCANNED,
    tokenSnapshot: 'token',
    acceptedScanAttemptId: 'attempt',
    deviceId: 'mobile-1',
    ...changes,
  })

describe('attendanceEntry (what stands where the signature would be)', () => {
  it('prints the scan time of a student who checked in', () => {
    expect(attendanceEntry(scanned(), false)).toBe('5:32 PM')
    expect(attendanceEntry(scanned({ status: 'late' }), false)).toBe('5:32 PM (Late)')
    expect(attendanceEntry(scanned({ status: 'disputed' }), false)).toBe('5:32 PM (For review)')
    expect(attendanceEntry(scanned({ status: 'excused' }), false)).toBe('5:32 PM (Excused)')
  })

  it('recognises a scan written by the ingestion gateway, which keeps no token on the row', () => {
    const gateway = row({ timestamp: SCANNED, deviceId: 'mobile-1' })
    expect(attendanceEntry(gateway, false)).toBe('5:32 PM')
  })

  // The heart of it: these rows all carry a timestamp that is not a check-in.
  it.each([
    [
      'a mark the professor typed on a new row',
      row({ manuallySet: true, deviceId: 'manual' }),
      'Present (marked by instructor)',
    ],
    ['a mark the professor changed on an untouched row', row({ manuallySet: true }), 'Present (marked by instructor)'],
    ['an imported mark', row({ manuallySet: true, importId: 'import-1' }), 'Present (imported by instructor)'],
    ['a late mark the professor typed', row({ status: 'late', manuallySet: true }), 'Late (marked by instructor)'],
    ['an absence', row({ status: 'absent' }), 'Absent'],
    ['a class still waiting for the student', row({ status: 'pending' }), 'Not yet recorded'],
    ['a present row with no evidence', row(), 'Present'],
  ])('prints no time for %s', (_case, record, expected) => {
    const entry = attendanceEntry(record, false)
    expect(entry).toBe(expected)
    expect(entry).not.toMatch(/\d:\d\d/)
  })

  it('keeps the real scan time when the professor changed the status afterwards, and says so', () => {
    expect(attendanceEntry(scanned({ status: 'late', manuallySet: true }), false)).toBe(
      '5:32 PM (Late, set by instructor)',
    )
    expect(attendanceEntry(scanned({ manuallySet: true }), false)).toBe('5:32 PM (set by instructor)')
  })

  it('never puts a time beside an absence, even when a rejected scan is on the row', () => {
    expect(attendanceEntry(scanned({ status: 'absent', manuallySet: true }), false)).toBe('Absent')
  })

  it('shows both checkpoints of an online class', () => {
    const online = row({
      checkInTime: SCANNED,
      checkOutTime: LEFT,
      checkInToken: 'a',
      checkOutToken: 'b',
      deviceId: 'web-1',
    })
    expect(attendanceEntry(online, true)).toBe('In 5:32 PM, Out 7:25 PM')
  })

  it('does not pass off the class start as a check-in when only the check-out happened', () => {
    const onlyOut = row({
      status: 'incomplete',
      checkOutTime: LEFT,
      checkOutToken: 'b',
      checkOutAttemptId: 'out',
      deviceId: 'web-1',
    })
    expect(attendanceEntry(onlyOut, true)).toBe('Out 7:25 PM (Incomplete)')
  })

  it('reads online times from the scan attempts when the row has no times of its own', () => {
    const gateway = row({
      checkInAttemptId: 'in',
      checkInAttempt: { timestamp: SCANNED },
      deviceId: 'web-1',
      status: 'incomplete',
    })
    expect(attendanceEntry(gateway, true)).toBe('In 5:32 PM (Incomplete)')
  })

  it('says when there is no record at all', () => {
    expect(attendanceEntry(undefined, false)).toBe('No record')
  })

  it('treats the professor-typed device marker as no evidence', () => {
    expect(hasOwnCheckIn(row({ deviceId: 'manual' }))).toBe(false)
    expect(hasOwnCheckIn(row({ deviceId: 'mobile-1' }))).toBe(true)
  })

  it('counts every student once', () => {
    expect(
      countAttendance([
        row(),
        row({ status: 'late' }),
        row({ status: 'absent' }),
        row({ status: 'pending' }),
        undefined,
      ]),
    ).toEqual({
      students: 5,
      present: 1,
      late: 1,
      absent: 1,
      excused: 0,
      incomplete: 0,
      disputed: 0,
      unrecorded: 2,
    })
  })
})
