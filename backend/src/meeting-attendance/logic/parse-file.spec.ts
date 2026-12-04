import { buildReport } from './build-report'
import { MeetingFileError, parseDuration, parseMeetingFile, parseWhen } from './parse-file'

const TEAMS_V2 = [
  '1. Summary',
  'Meeting title\tFILI 012 Section 1',
  'Attended participants\t3',
  'Start time\t12/4/26, 9:00:05 AM',
  'End time\t12/4/26, 10:31:40 AM',
  'Meeting duration\t1h 31m 35s',
  '',
  '2. Participants',
  'Name\tFirst Join\tLast Leave\tIn-Meeting Duration\tEmail\tParticipant ID (UPN)\tRole',
  'Prof Juan Dela Cruz\t12/4/26, 9:00:05 AM\t12/4/26, 10:31:40 AM\t1h 31m 35s\tprof@x.edu\tprof@x.edu\tOrganizer',
  'Ana Reyes\t12/4/26, 9:02:00 AM\t12/4/26, 10:30:00 AM\t1h 20m\tana@student.x.edu\tana@student.x.edu\tAttendee',
  '',
  '3. In-Meeting Activities',
  'Name\tJoin Time\tLeave Time\tDuration\tEmail\tParticipant ID (UPN)\tRole',
  'Prof Juan Dela Cruz\t12/4/26, 9:00:05 AM\t12/4/26, 10:31:40 AM\t1h 31m 35s\tprof@x.edu\tprof@x.edu\tOrganizer',
  'Ana Reyes\t12/4/26, 9:02:00 AM\t12/4/26, 9:40:00 AM\t38m\tana@student.x.edu\tana@student.x.edu\tAttendee',
  'Ana Reyes\t12/4/26, 9:48:00 AM\t12/4/26, 10:30:00 AM\t42m\tana@student.x.edu\tana@student.x.edu\tAttendee',
  'Guest Visitor\t12/4/26, 9:10:00 AM\t12/4/26, 9:20:00 AM\t10m\t\t\tAttendee',
].join('\n')

const TEAMS_OLD = [
  'Full Name,User Action,Timestamp',
  'Ben Santos,Joined,"12/4/2026, 9:03:00 AM"',
  'Ben Santos,Left,"12/4/2026, 9:33:00 AM"',
  'Ben Santos,Joined,"12/4/2026, 9:35:00 AM"',
  'Ben Santos,Left,"12/4/2026, 10:05:00 AM"',
].join('\n')

const MEET_SHEET = [
  'First name,Last name,Email,Duration,Time joined,Time exited',
  'Carla,Cruz,carla@student.x.edu,1 hr 20 min,9:05 AM,10:25 AM',
  'Dan,Lim,,15 min,9:50 AM,10:05 AM',
].join('\n')

const ROSTER = [
  { studentId: 'ana', fullName: 'Reyes, Ana M.', studentNumber: '2024-00001-SM-0', email: 'ana@student.x.edu' },
  { studentId: 'ben', fullName: 'Santos, Ben', studentNumber: '2024-00002-SM-0', email: null },
  { studentId: 'carla', fullName: 'Cruz, Carla', studentNumber: '2024-00003-SM-0', email: null },
  { studentId: 'eve', fullName: 'Ong, Eve', studentNumber: '2024-00004-SM-0', email: null },
]

const context = { classDate: '2026-12-04' }

describe('meeting attendance files', () => {
  it('reads the current Teams report, keeping every rejoin', () => {
    const parsed = parseMeetingFile(TEAMS_V2, context)
    expect(parsed.provider).toBe('microsoft_teams')
    expect(parsed.meetingTitle).toBe('FILI 012 Section 1')
    expect(parsed.meetingStart?.toISOString()).toBe('2026-12-04T01:00:05.000Z')
    const report = buildReport(parsed.people, ROSTER)
    const ana = report.participants.find((person) => person.studentId === 'ana')!
    expect(ana).toMatchObject({ matchedBy: 'email', joins: 2, minutes: 80, firstJoin: '2026-12-04T01:02:00.000Z' })
    expect(report.participants.find((person) => person.displayName === 'Guest Visitor')?.matchedBy).toBe('none')
    expect(report.notInMeeting.map((student) => student.studentId)).toEqual(
      ['carla', 'eve', 'ben'].sort((a, b) =>
        ROSTER.find((s) => s.studentId === a)!.fullName.localeCompare(ROSTER.find((s) => s.studentId === b)!.fullName),
      ),
    )
  })

  it('reads the older Teams join and leave log', () => {
    const parsed = parseMeetingFile(TEAMS_OLD, context)
    expect(parsed.provider).toBe('microsoft_teams')
    const [ben] = buildReport(parsed.people, ROSTER).participants
    expect(ben).toMatchObject({ studentId: 'ben', matchedBy: 'name', joins: 2, minutes: 60 })
  })

  it('reads the Google Meet attendance sheet, times on the class day', () => {
    const parsed = parseMeetingFile(MEET_SHEET, context)
    expect(parsed.provider).toBe('google_meet')
    const report = buildReport(parsed.people, ROSTER)
    const carla = report.participants.find((person) => person.studentId === 'carla')!
    expect(carla).toMatchObject({ matchedBy: 'name', minutes: 80, firstJoin: '2026-12-04T01:05:00.000Z' })
    expect(report.participants.find((person) => person.displayName === 'Dan Lim')?.studentId).toBeNull()
  })

  it('reads 4/12 or 12/4 as the class date, and durations in any common form', () => {
    expect(parseWhen('4/12/2026 9:00 AM', '2026-12-04')?.toISOString()).toBe('2026-12-04T01:00:00.000Z')
    expect(parseWhen('12/4/2026 9:00 PM', '2026-12-04')?.toISOString()).toBe('2026-12-04T13:00:00.000Z')
    expect(parseWhen('2026-12-04T01:00:00Z', '2026-12-04')?.toISOString()).toBe('2026-12-04T01:00:00.000Z')
    expect(parseDuration('1h 2m 3s')).toBe(3723)
    expect(parseDuration('01:02:03')).toBe(3723)
    expect(parseDuration('45 min')).toBe(2700)
  })

  it('refuses a file that is not an attendance report', () => {
    expect(() => parseMeetingFile('hello,world\n1,2', context)).toThrow(MeetingFileError)
    expect(() => parseMeetingFile('', context)).toThrow(/empty/)
  })
})
