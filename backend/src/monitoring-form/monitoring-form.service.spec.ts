import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common'
import { ClassDetailsSchema, MonitoringFormSettingsSchema } from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { courseSectionLabel, MonitoringFormService, printedMeeting, wasHeld } from './monitoring-form.service'

const TEACHER = { id: 'teacher-1', role: 'teacher' } as RequestUser
const OTHER = { id: 'teacher-2', role: 'teacher' } as RequestUser
const ADMIN = { id: 'admin-1', role: 'super_admin', scope: 'institution' } as unknown as RequestUser
const STUDENT = { id: 's-1', role: 'student' } as RequestUser
const NOW = new Date('2026-11-02T04:00:00Z')

const section = {
  id: 'sec-1',
  teacherId: 'teacher-1',
  section: '3-1',
  course: 'BSIT',
  room: 'Room 204',
  semester: 'First Semester, AY 2026-2027',
  onlinePlatform: 'Microsoft Teams',
  meetingLink: 'https://teams.microsoft.com/l/meetup-join/sample',
  subject: { name: 'Sample Subject', code: 'SUBJ 101' },
  teacher: { fullName: 'Juan Dela Cruz', printedName: null as string | null },
  enrollments: [
    {
      enrolledAt: new Date('2026-08-01T00:00:00Z'),
      student: { id: 'u-b', studentId: '2024-00002-MN-0', fullName: 'B Student' },
    },
    {
      enrolledAt: new Date('2026-08-01T00:00:00Z'),
      student: { id: 'u-a', studentId: '2024-00001-MN-0', fullName: 'A Student' },
    },
    // Joined after the October classes.
    {
      enrolledAt: new Date('2026-10-20T00:00:00Z'),
      student: { id: 'u-c', studentId: '2024-00003-MN-0', fullName: 'C Student' },
    },
  ],
}

const record = (studentId: string, fullName: string, status = 'present') => ({
  studentId,
  studentName: fullName,
  status,
  timestamp: new Date('2026-10-03T09:32:00Z'),
  manuallySet: false,
  importId: null,
  deviceId: 'mobile-1',
  tokenSnapshot: 'token',
  checkInToken: null,
  checkOutToken: null,
  checkInTime: null,
  checkOutTime: null,
  acceptedScanAttemptId: null,
  checkInAttemptId: null,
  checkOutAttemptId: null,
  checkInAttempt: null,
  checkOutAttempt: null,
  student: { studentId: `no-${studentId}`, fullName },
})

const session = (changes: Record<string, unknown> = {}) => ({
  id: 'ses-1',
  sectionId: 'sec-1',
  date: '2026-10-03',
  startTime: '17:30',
  endTime: '19:30',
  room: 'Room 204',
  mode: 'in_person',
  isActive: false,
  endedAt: new Date('2026-10-03T11:30:00Z'),
  onlinePlatform: null,
  meetingLink: null,
  activities: null,
  teachingStrategy: null,
  attendanceRecords: [record('u-a', 'A Student')],
  proofsOfClass: [],
  _count: { proofsOfClass: 0 },
  ...changes,
})

function setup(sessions = [session()]) {
  const prisma = {
    section: {
      findUnique: jest.fn().mockResolvedValue(section),
      update: jest.fn().mockResolvedValue({}),
      findFirst: jest.fn().mockResolvedValue({ id: 'sec-1' }),
      count: jest.fn().mockResolvedValue(1),
    },
    session: {
      findUnique: jest.fn().mockResolvedValue(sessions[0] ?? null),
      findMany: jest.fn().mockResolvedValue(sessions),
      update: jest.fn().mockResolvedValue({}),
    },
    user: { update: jest.fn().mockResolvedValue({}) },
    institutionSetting: {
      findMany: jest.fn().mockResolvedValue([
        { key: 'institution_name', value: 'Example Polytechnic' },
        { key: 'form_academic_head_name', value: 'Dr. Head' },
      ]),
    },
    $transaction: jest.fn(),
  }
  prisma.$transaction.mockImplementation((work: (tx: unknown) => unknown) => work(prisma))
  const storage = { read: jest.fn() }
  return { prisma, storage, service: new MonitoringFormService(prisma as never, storage as never) }
}

describe('monitoring forms', () => {
  describe('which classes were held', () => {
    const base = { date: '2026-10-03', isActive: false, endedAt: null }
    it('counts started, ended and marked classes that are not in the future', () => {
      expect(wasHeld({ ...base, isActive: true }, 0, '2026-10-03')).toBe(true)
      expect(wasHeld({ ...base, endedAt: new Date() }, 0, '2026-10-04')).toBe(true)
      expect(wasHeld(base, 3, '2026-10-04')).toBe(true)
      expect(wasHeld(base, 0, '2026-10-04')).toBe(false)
      expect(wasHeld({ ...base, endedAt: new Date() }, 3, '2026-10-02')).toBe(false)
    })
  })

  it('labels the course, year and section without repeating the course', () => {
    expect(courseSectionLabel('BSIT', '3-1')).toBe('BSIT 3-1')
    expect(courseSectionLabel('BSIT', 'BSIT 3-1')).toBe('BSIT 3-1')
    expect(courseSectionLabel(null, 'A')).toBe('A')
  })

  it('prints a meeting for online classes only, filling gaps from the section', () => {
    const none = { onlinePlatform: null, meetingLink: null }
    const typed = { onlinePlatform: 'Zoom', meetingLink: 'https://zoom.us/j/1' }
    expect(printedMeeting({ mode: 'online', ...none }, section).platform).toBe('Microsoft Teams')
    // Face to face prints N/A, even if a meeting was once typed for it.
    expect(printedMeeting({ mode: 'in_person', ...typed }, section)).toEqual({ platform: null, meetingLink: null })
    expect(printedMeeting({ mode: 'in_person', heldOnline: true, ...typed }, section)).toEqual({
      platform: 'Zoom',
      meetingLink: 'https://zoom.us/j/1',
    })
    // A class's own link is never labelled with the section's platform.
    expect(
      printedMeeting({ mode: 'online', onlinePlatform: null, meetingLink: 'https://meet.google.com/abc' }, section),
    ).toEqual({ platform: 'Google Meet', meetingLink: 'https://meet.google.com/abc' })
  })

  describe('preview', () => {
    it('lists held classes with their counts, leaving later joiners off earlier classes', async () => {
      const { service } = setup([
        session(),
        session({ id: 'ses-2', date: '2026-10-24', attendanceRecords: [] }),
        session({ id: 'ses-3', date: '2026-10-31', endedAt: null, attendanceRecords: [] }),
      ])
      const preview = await service.preview(TEACHER, 'sec-1', '2026-10', NOW)
      expect(preview.classes.map((item) => item.sessionId)).toEqual(['ses-1', 'ses-2'])
      expect(preview.notHeld).toBe(1)
      // A (scanned) and B (no record); C had not joined on October 3.
      expect(preview.classes[0].attendance).toMatchObject({ students: 2, present: 1, unrecorded: 1 })
      expect(preview.classes[0].warnings).toEqual(['1 student without a final mark'])
      expect(preview.classes[1].attendance.students).toBe(3)
      expect(preview).toMatchObject({
        courseSection: 'BSIT 3-1',
        facultyName: 'Juan Dela Cruz',
        academicHeadName: 'Dr. Head',
        campusDirectorName: null,
        canEdit: true,
      })
    })

    it('warns about an online class that has no platform or link', async () => {
      const { service, prisma } = setup([session({ mode: 'online' })])
      prisma.section.findUnique.mockResolvedValue({ ...section, onlinePlatform: null, meetingLink: null })
      const preview = await service.preview(TEACHER, 'sec-1', '2026-10', NOW)
      expect(preview.classes[0].warnings).toEqual(
        expect.arrayContaining(['Online class without a platform', 'Online class without a meeting link']),
      )
    })

    it('lets an administrator read but not change', async () => {
      const { service } = setup()
      await expect(service.preview(ADMIN, 'sec-1', '2026-10', NOW)).resolves.toMatchObject({ canEdit: false })
      await expect(service.saveSettings(ADMIN, 'sec-1', { onlinePlatform: 'x' })).rejects.toBeInstanceOf(
        ForbiddenException,
      )
    })

    it('refuses another professor and students', async () => {
      const { service } = setup()
      for (const user of [OTHER, STUDENT]) {
        await expect(service.preview(user, 'sec-1', '2026-10', NOW)).rejects.toBeInstanceOf(ForbiddenException)
        await expect(service.classForm(user, 'ses-1', NOW)).rejects.toBeInstanceOf(ForbiddenException)
        await expect(
          service.monthlyForm(user, 'sec-1', { month: '2026-10', attachSheets: true }, NOW),
        ).rejects.toBeInstanceOf(ForbiddenException)
        await expect(service.saveClassDetails(user, 'ses-1', { activities: 'x' })).rejects.toBeInstanceOf(
          ForbiddenException,
        )
      }
    })
  })

  describe('the month as a spreadsheet', () => {
    it('puts one class on each row, with a meeting for online classes only', async () => {
      const { service } = setup([
        session(),
        session({
          id: 'ses-2',
          date: '2026-10-10',
          mode: 'online',
          onlinePlatform: 'Google Meet',
          meetingLink: 'https://meet.google.com/abc-defg-hij',
          activities: 'Reporting\n=HYPERLINK("x")',
        }),
      ])

      const file = await service.monthlySpreadsheet(TEACHER, 'sec-1', '2026-10', NOW)
      const lines = file.body
        .toString('utf8')
        .replace(/^\uFEFF/, '')
        .split('\n')

      expect(file.filename).toMatch(/2026-10\.csv$/)
      expect(file.contentType).toContain('text/csv')
      expect(lines[0]).toContain('"Platform Used (If Online)","Conference Meeting Link (If Online)"')
      expect(lines[1]).toContain('"Face to face","N/A","N/A"')
      expect(lines[2]).toContain('"Online","Google Meet","https://meet.google.com/abc-defg-hij"')
      expect(lines[2]).toContain('"Reporting; =HYPERLINK(""x"")"')
    })

    it('is refused to another professor', async () => {
      const { service } = setup()
      await expect(service.monthlySpreadsheet(OTHER, 'sec-1', '2026-10', NOW)).rejects.toBeInstanceOf(
        ForbiddenException,
      )
    })
  })

  describe('saving', () => {
    it('changes only what was sent, and the printed name only on the professor’s own account', async () => {
      const { service, prisma } = setup()
      await service.saveSettings(TEACHER, 'sec-1', { printedName: 'Prof. Juan Dela Cruz' })
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'teacher-1' },
        data: { printedName: 'Prof. Juan Dela Cruz' },
      })
      expect(prisma.section.update).not.toHaveBeenCalled()
    })

    it('never touches attendance when class details are saved', async () => {
      const { service, prisma } = setup()
      await service.saveClassDetails(TEACHER, 'ses-1', { activities: 'Group reporting' })
      expect(prisma.session.update).toHaveBeenCalledWith({
        where: { id: 'ses-1' },
        data: {
          activities: 'Group reporting',
          onlinePlatform: undefined,
          meetingLink: undefined,
          teachingStrategy: undefined,
          heldOnline: undefined,
        },
      })
    })

    const typedByProfessor = { ...record('u-a', 'A Student'), tokenSnapshot: null, deviceId: 'manual' }
    const save = (changes: Record<string, unknown>, input: Record<string, unknown>) => {
      const { service, prisma } = setup([session(changes)])
      const saved = () => prisma.session.update.mock.calls[0][0].data
      return { attempt: service.saveClassDetails(TEACHER, 'ses-1', input), prisma, saved }
    }

    it('takes no meeting for a face-to-face class', async () => {
      const { attempt, prisma } = save({}, { meetingLink: 'https://zoom.us/j/1' })
      await expect(attempt).rejects.toThrow(/face to face/)
      expect(prisma.session.update).not.toHaveBeenCalled()
    })

    it('marks an unscanned class as held online and names the platform from the link', async () => {
      const { attempt, saved } = save(
        { attendanceRecords: [typedByProfessor] },
        { heldOnline: true, meetingLink: 'https://meet.google.com/abc' },
      )
      await attempt
      expect(saved()).toMatchObject({
        heldOnline: true,
        meetingLink: 'https://meet.google.com/abc',
        onlinePlatform: 'Google Meet',
      })
    })

    it('keeps a class a student scanned in to as face to face', async () => {
      const { attempt, prisma } = save({}, { heldOnline: true })
      await expect(attempt).rejects.toThrow(/stays face to face/)
      expect(prisma.session.update).not.toHaveBeenCalled()
    })

    it('forgets the meeting when "held online" is switched off', async () => {
      const { attempt, saved } = save(
        { heldOnline: true, attendanceRecords: [typedByProfessor] },
        { heldOnline: false },
      )
      await attempt
      expect(saved()).toMatchObject({ heldOnline: false, meetingLink: null, onlinePlatform: null })
    })

    it('saves the link of an online class before it is held, and ignores "held online" there', async () => {
      const { attempt, saved } = save(
        { mode: 'online', endedAt: null, attendanceRecords: [], date: '2099-01-05' },
        { heldOnline: true, meetingLink: 'https://teams.microsoft.com/l/x', onlinePlatform: null },
      )
      await attempt
      expect(saved()).toMatchObject({ onlinePlatform: 'Microsoft Teams', heldOnline: undefined })
    })

    it('accepts only real web links, so a form can never carry a script link', () => {
      for (const bad of [
        'javascript:alert(1)',
        'file:///c:/secret',
        'teams.microsoft.com/x',
        'https://a b.com',
        'https://localhost',
      ]) {
        expect(ClassDetailsSchema.safeParse({ meetingLink: bad }).success).toBe(false)
        expect(MonitoringFormSettingsSchema.safeParse({ meetingLink: bad }).success).toBe(false)
      }
      expect(ClassDetailsSchema.parse({ meetingLink: ' https://meet.google.com/abc ' })).toEqual({
        meetingLink: 'https://meet.google.com/abc',
      })
    })

    it('clears a field sent empty, leaves out fields not sent, and refuses unknown ones', () => {
      expect(ClassDetailsSchema.parse({ activities: '   ', meetingLink: '' })).toEqual({
        activities: null,
        meetingLink: null,
      })
      expect(ClassDetailsSchema.safeParse({ status: 'present' }).success).toBe(false)
      expect(ClassDetailsSchema.safeParse({ activities: 'x'.repeat(601) }).success).toBe(false)
    })
  })

  describe('documents', () => {
    const pages = (body: Buffer) => body.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0

    it('makes one class monitoring form', async () => {
      const { service } = setup()
      const document = await service.classForm(TEACHER, 'ses-1', NOW)
      expect(document.filename).toBe('class-monitoring-form-SUBJ-101-3-1-2026-10-03.pdf')
      expect(document.body.subarray(0, 5).toString()).toBe('%PDF-')
      expect(pages(document.body)).toBe(1)
    })

    it('makes no form for a class that has not been held', async () => {
      const { service } = setup([session({ endedAt: null, attendanceRecords: [] })])
      await expect(service.classForm(TEACHER, 'ses-1', NOW)).rejects.toBeInstanceOf(BadRequestException)
      await expect(
        service.monthlyForm(TEACHER, 'sec-1', { month: '2026-10', attachSheets: true }, NOW),
      ).rejects.toBeInstanceOf(NotFoundException)
    })

    it('adds one sheet per class only when asked, and the small copies add no pages of their own', async () => {
      const three = [
        session(),
        session({ id: 'ses-2', date: '2026-10-10' }),
        session({ id: 'ses-3', date: '2026-10-17' }),
      ]
      const { service } = setup(three)
      const table = await service.monthlyForm(TEACHER, 'sec-1', { month: '2026-10', attachSheets: false }, NOW)
      const full = await service.monthlyForm(TEACHER, 'sec-1', { month: '2026-10', attachSheets: true }, NOW)
      // One row on the first page, two on the second with the signature blocks after them.
      expect(pages(table.body)).toBeLessThanOrEqual(3)
      expect(pages(full.body)).toBe(pages(table.body) + 3)
      expect(full.filename).toBe('monitoring-form-SUBJ-101-3-1-2026-10.pdf')
    })

    it('still makes the form when a stored photo cannot be read', async () => {
      const { service, storage } = setup([session({ proofsOfClass: [{ id: 'p-1', photoUrl: 'missing' }] })])
      storage.read.mockRejectedValue(new Error('gone'))
      await expect(service.classForm(TEACHER, 'ses-1', NOW)).resolves.toMatchObject({
        contentType: 'application/pdf',
      })
    })

    it('puts the class photos on their own page after the signatures', async () => {
      const { service, storage } = setup([session({ proofsOfClass: [{ id: 'p-1', photoUrl: 'missing' }] })])
      storage.read.mockRejectedValue(new Error('gone'))
      const document = await service.classForm(TEACHER, 'ses-1', NOW)
      expect(pages(document.body)).toBe(2)
    })
  })
})
