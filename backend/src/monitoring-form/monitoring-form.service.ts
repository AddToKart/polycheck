import { NotificationsService } from '../notifications/notifications.service'
import { notifyOnlineClassLink } from '../common/meeting'
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common'
import {
  FORM_ACADEMIC_HEAD_SETTING,
  FORM_CAMPUS_DIRECTOR_SETTING,
  INSTITUTION_CAMPUS_KEY,
  INSTITUTION_NAME_KEY,
  MONITORING_FORM_LIMITS,
  campusHeading,
  courseShortLabel,
  formatCampusDate,
  monitoringMonthLabel,
  platformFromLink,
  resolveBranding,
  type ClassDetails,
  type ClassDetailsInput,
  type ClassDetailsView,
  type MonitoringFormClass,
  type MonitoringFormPreview,
  type MonitoringFormSettingsInput,
} from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { adminSectionInScope } from '../common/admin-scope'
import type { Prisma } from '../prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { ProofStorageService } from '../proofs/proof-storage.service'
import { attendanceEntry, countAttendance, hasOwnCheckIn, type SheetRecord } from './logic/attendance-entry'
import {
  createFormDocument,
  drawClassForm,
  drawMonthlyForm,
  type Letterhead,
  type SheetData,
  type SheetPhoto,
} from './logic/forms-pdf'
import { spreadsheet } from '../common/utils/spreadsheet'

export interface FormDocument {
  filename: string
  contentType: 'application/pdf' | 'text/csv; charset=utf-8'
  body: Buffer
}

const sectionSelect = {
  id: true,
  teacherId: true,
  section: true,
  course: true,
  room: true,
  semester: true,
  onlinePlatform: true,
  meetingLink: true,
  subject: { select: { name: true, code: true } },
  teacher: { select: { fullName: true, printedName: true } },
  enrollments: {
    select: { enrolledAt: true, student: { select: { id: true, studentId: true, fullName: true } } },
  },
} satisfies Prisma.SectionSelect

type FormSection = Prisma.SectionGetPayload<{ select: typeof sectionSelect }>

const sessionSelect = {
  id: true,
  sectionId: true,
  date: true,
  startTime: true,
  endTime: true,
  room: true,
  mode: true,
  heldOnline: true,
  isActive: true,
  endedAt: true,
  onlinePlatform: true,
  meetingLink: true,
  activities: true,
  teachingStrategy: true,
  attendanceRecords: {
    select: {
      studentId: true,
      studentName: true,
      status: true,
      timestamp: true,
      manuallySet: true,
      importId: true,
      deviceId: true,
      tokenSnapshot: true,
      checkInToken: true,
      checkOutToken: true,
      checkInTime: true,
      checkOutTime: true,
      acceptedScanAttemptId: true,
      checkInAttemptId: true,
      checkOutAttemptId: true,
      checkInAttempt: { select: { timestamp: true } },
      checkOutAttempt: { select: { timestamp: true } },
      student: { select: { studentId: true, fullName: true } },
    },
  },
  proofsOfClass: {
    select: { id: true, photoUrl: true },
    orderBy: { uploadedAt: 'asc' },
    take: MONITORING_FORM_LIMITS.photosPerSheet,
  },
  _count: { select: { proofsOfClass: true } },
} satisfies Prisma.SessionSelect

type FormSession = Prisma.SessionGetPayload<{ select: typeof sessionSelect }>

/**
 * A class counts as held once it was started, ended or has marks, and its date has come. A meeting that was
 * only scheduled is not something the professor taught, so no form lists it.
 */
export function wasHeld(
  session: { date: string; isActive: boolean; endedAt: Date | null },
  recordCount: number,
  today: string,
) {
  return session.date <= today && (session.isActive || session.endedAt !== null || recordCount > 0)
}

/** "BSIT 3-1", without repeating a course the section name already starts with. */
export function courseSectionLabel(course: string | null, section: string): string {
  const short = courseShortLabel(course)
  if (!short || section.toLowerCase().startsWith(short.toLowerCase())) return section
  return `${short} ${section}`
}

/** An online class, or a past one recorded as face to face that the professor says was held online. */
export function wasOnline(session: { mode: string; heldOnline?: boolean }): boolean {
  return session.mode === 'online' || Boolean(session.heldOnline)
}

function ownDetails(session: FormSession): ClassDetails {
  const online = wasOnline(session)
  return {
    // A face-to-face class has no meeting, whatever was once typed for it.
    onlinePlatform: online ? session.onlinePlatform : null,
    meetingLink: online ? session.meetingLink : null,
    activities: session.activities,
    teachingStrategy: session.teachingStrategy,
    heldOnline: Boolean(session.heldOnline),
  }
}

/**
 * What the form prints: N/A for face to face. An online class prints its own meeting, or the one saved on
 * the section by older versions of the app.
 */
export function printedMeeting(
  session: { mode: string; heldOnline?: boolean; onlinePlatform: string | null; meetingLink: string | null },
  section: { onlinePlatform: string | null; meetingLink: string | null },
) {
  if (!wasOnline(session)) return { platform: null, meetingLink: null }
  const ownLinkPlatform = session.meetingLink ? platformFromLink(session.meetingLink) : section.onlinePlatform
  return {
    platform: session.onlinePlatform ?? ownLinkPlatform,
    meetingLink: session.meetingLink ?? section.meetingLink,
  }
}

/** Everyone with a record for the class, plus classmates who had already joined and have none. */
export function sheetRoster(
  enrollments: FormSection['enrollments'],
  records: FormSession['attendanceRecords'],
  classDate: string,
) {
  const marked = new Set(records.map((record) => record.studentId))
  const rows: Array<{ number: string; name: string; record: SheetRecord | undefined }> = records.map((record) => ({
    number: record.student.studentId ?? '',
    name: record.student.fullName || record.studentName,
    record,
  }))
  for (const enrollment of enrollments) {
    if (marked.has(enrollment.student.id) || formatCampusDate(enrollment.enrolledAt) > classDate) continue
    rows.push({ number: enrollment.student.studentId ?? '', name: enrollment.student.fullName, record: undefined })
  }
  return rows.sort((left, right) => left.name.localeCompare(right.name))
}

function warningsFor(
  session: FormSession,
  meeting: ReturnType<typeof printedMeeting>,
  counts: MonitoringFormClass['attendance'],
) {
  const warnings: string[] = []
  if (wasOnline(session) && !meeting.platform) warnings.push('Online class without a platform')
  if (wasOnline(session) && !meeting.meetingLink) warnings.push('Online class without a meeting link')
  if (session.isActive) warnings.push('This class is still running')
  else if (counts.unrecorded) warnings.push(`${plural(counts.unrecorded, 'student')} without a final mark`)
  if (counts.disputed) warnings.push(`${plural(counts.disputed, 'mark')} waiting for your review`)
  return warnings
}

/**
 * Only a face-to-face record nobody checked in to may be relabelled: a student's own in-person check-in
 * proves the class met in the room.
 */
function canMarkHeldOnline(session: FormSession): boolean {
  return session.mode === 'in_person' && !session.attendanceRecords.some(hasOwnCheckIn)
}

function classDetailsUpdate(session: FormSession, input: ClassDetailsInput): Prisma.SessionUpdateInput {
  const { activities, teachingStrategy } = input
  let { onlinePlatform, meetingLink } = input
  const heldOnline = session.mode === 'in_person' ? input.heldOnline : undefined
  if (heldOnline && !session.heldOnline && !canMarkHeldOnline(session)) {
    throw new BadRequestException('Students checked in to this class in the room, so it stays face to face')
  }
  const online = session.mode === 'online' || (heldOnline ?? session.heldOnline)
  if (!online) {
    if (onlinePlatform || meetingLink) {
      throw new BadRequestException(
        'This class is face to face, so it has no platform or meeting link. If it was really held online, turn on “Held online” first.',
      )
    }
    // Switching "held online" off also forgets the meeting typed for it.
    if (heldOnline === false) {
      onlinePlatform = null
      meetingLink = null
    }
  } else if (meetingLink && !onlinePlatform && (onlinePlatform === null || !session.onlinePlatform)) {
    onlinePlatform = platformFromLink(meetingLink) ?? onlinePlatform
  }
  return { onlinePlatform, meetingLink, activities, teachingStrategy, heldOnline }
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

@Injectable()
export class MonitoringFormService {
  private readonly logger = new Logger(MonitoringFormService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ProofStorageService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  async preview(
    user: RequestUser,
    sectionId: string,
    month?: string,
    now = new Date(),
  ): Promise<MonitoringFormPreview> {
    const section = await this.readableSection(user, sectionId)
    const today = formatCampusDate(now)
    const months = await this.heldMonths(sectionId, today)
    const chosen = month ?? months[0] ?? today.slice(0, 7)
    const sessions = await this.monthSessions(sectionId, chosen)
    const held = sessions.filter((session) => wasHeld(session, session.attendanceRecords.length, today))
    const [signatories] = await Promise.all([this.signatories()])
    return {
      sectionId,
      courseSection: courseSectionLabel(section.course, section.section),
      subjectCode: section.subject.code,
      subjectName: section.subject.name,
      semester: section.semester,
      month: chosen,
      months,
      facultyName: section.teacher.printedName ?? section.teacher.fullName,
      printedName: section.teacher.printedName,
      academicHeadName: signatories.academicHead,
      campusDirectorName: signatories.campusDirector,
      onlinePlatform: section.onlinePlatform,
      meetingLink: section.meetingLink,
      canEdit: user.role === 'teacher' && section.teacherId === user.id,
      notHeld: sessions.length - held.length,
      classes: held.map((session) => {
        const meeting = printedMeeting(session, section)
        const roster = sheetRoster(section.enrollments, session.attendanceRecords, session.date)
        const attendance = countAttendance(roster.map((row) => row.record))
        return {
          sessionId: session.id,
          date: session.date,
          startTime: session.startTime,
          endTime: session.endTime,
          mode: session.mode,
          online: wasOnline(session),
          room: session.room ?? section.room,
          platform: meeting.platform,
          meetingLink: meeting.meetingLink,
          details: ownDetails(session),
          canMarkHeldOnline: canMarkHeldOnline(session),
          attendance,
          photoCount: session._count.proofsOfClass,
          warnings: warningsFor(session, meeting, attendance),
        }
      }),
    }
  }

  async saveSettings(user: RequestUser, sectionId: string, input: MonitoringFormSettingsInput): Promise<void> {
    await this.ownSection(user, sectionId)
    const { printedName, onlinePlatform, meetingLink } = input
    await this.prisma.$transaction(async (tx) => {
      if (printedName !== undefined) {
        await tx.user.update({ where: { id: user.id }, data: { printedName } })
      }
      if (onlinePlatform !== undefined || meetingLink !== undefined) {
        await tx.section.update({ where: { id: sectionId }, data: { onlinePlatform, meetingLink } })
      }
    })
  }

  async classDetails(user: RequestUser, sessionId: string, now = new Date()): Promise<ClassDetailsView> {
    const session = await this.findSession(sessionId)
    const section = await this.readableSection(user, session.sectionId)
    return {
      sessionId,
      sectionId: session.sectionId,
      mode: session.mode,
      details: ownDetails(session),
      sectionDefaults: { onlinePlatform: section.onlinePlatform, meetingLink: section.meetingLink },
      held: wasHeld(session, session.attendanceRecords.length, formatCampusDate(now)),
      canMarkHeldOnline: canMarkHeldOnline(session),
      canEdit: user.role === 'teacher' && section.teacherId === user.id,
    }
  }

  /** Works before the class too, so the meeting link can be given to students ahead of time. */
  async saveClassDetails(user: RequestUser, sessionId: string, input: ClassDetailsInput): Promise<ClassDetailsView> {
    const session = await this.findSession(sessionId)
    await this.ownSection(user, session.sectionId)
    const updated = await this.prisma.session.update({
      where: { id: sessionId },
      data: classDetailsUpdate(session, input),
    })
    // A link added or changed on an online class that has not ended reaches the students in PolyCheck.
    if (updated.mode === 'online' && updated.meetingLink && updated.meetingLink !== session.meetingLink) {
      await notifyOnlineClassLink(this.prisma, this.notifications, [updated], (message) => this.logger.warn(message))
    }
    return this.classDetails(user, sessionId)
  }

  /** One class's Class Monitoring Form. */
  async classForm(user: RequestUser, sessionId: string, now = new Date()): Promise<FormDocument> {
    const session = await this.findSession(sessionId)
    const section = await this.readableSection(user, session.sectionId)
    if (!wasHeld(session, session.attendanceRecords.length, formatCampusDate(now))) {
      throw new BadRequestException('This class has not been held yet, so there is no attendance to put on its form')
    }
    const [head, signatories] = await Promise.all([this.letterhead(), this.signatories()])
    const { doc, finish } = createFormDocument('Class Monitoring Form', head.institution)
    drawClassForm(doc, head, await this.sheet(doc, section, session, signatories.academicHead))
    return {
      filename: fileName('class-monitoring-form', section.subject.code, section.section, session.date),
      contentType: 'application/pdf',
      body: await finish(),
    }
  }

  /** What the monthly form says about each class held, one row each, for a spreadsheet. */
  async monthlySpreadsheet(
    user: RequestUser,
    sectionId: string,
    month: string,
    now = new Date(),
  ): Promise<FormDocument> {
    const form = await this.preview(user, sectionId, month, now)
    if (!form.classes.length) {
      throw new NotFoundException(`No classes were held in ${monitoringMonthLabel(month)}`)
    }
    const oneLine = (value: string | null) => (value ?? '').replace(/\s*\r?\n\s*/g, '; ')
    const rows = form.classes.map((item) => [
      item.date,
      item.startTime,
      item.endTime,
      form.courseSection,
      form.subjectCode,
      form.subjectName,
      item.online ? 'Online' : 'Face to face',
      item.online ? (item.platform ?? '') : 'N/A',
      item.online ? (item.meetingLink ?? '') : 'N/A',
      oneLine(item.details.activities),
      oneLine(item.details.teachingStrategy),
      item.attendance.present,
      item.attendance.late,
      item.attendance.absent,
      item.attendance.excused,
      item.attendance.incomplete,
      item.photoCount,
    ])
    return {
      filename: fileName('monitoring-form', form.subjectCode, form.courseSection, month).replace(/\.pdf$/, '.csv'),
      contentType: 'text/csv; charset=utf-8',
      body: spreadsheet([
        [
          'Session Date',
          'Start',
          'End',
          'Course, Year & Section',
          'Course Code',
          'Subject Description',
          'Delivery',
          'Platform Used (If Online)',
          'Conference Meeting Link (If Online)',
          'Activities',
          'Teaching Strategy',
          'Present',
          'Late',
          'Absent',
          'Excused',
          'Incomplete',
          'Photos',
        ],
        ...rows,
        [],
        [`Name of faculty: ${form.facultyName}`],
        [`Semester: ${form.semester}`],
        [`Month: ${monitoringMonthLabel(month)}`],
      ]),
    }
  }

  /** The section's classes of one month, as the professor hands it to the Campus Director. */
  async monthlyForm(
    user: RequestUser,
    sectionId: string,
    options: { month: string; dateSubmitted?: string; attachSheets: boolean },
    now = new Date(),
  ): Promise<FormDocument> {
    const section = await this.readableSection(user, sectionId)
    const today = formatCampusDate(now)
    const sessions = (await this.monthSessions(sectionId, options.month)).filter((session) =>
      wasHeld(session, session.attendanceRecords.length, today),
    )
    if (!sessions.length) {
      throw new NotFoundException(`No classes were held in ${monitoringMonthLabel(options.month)}`)
    }
    if (sessions.length > MONITORING_FORM_LIMITS.classesPerMonth) {
      throw new BadRequestException(`One monthly form holds up to ${MONITORING_FORM_LIMITS.classesPerMonth} classes`)
    }
    const [head, signatories] = await Promise.all([this.letterhead(), this.signatories()])
    const { doc, finish } = createFormDocument('Faculty Attendance Monitoring Form', head.institution)
    const rows = []
    // One class at a time, so only a few photo files are read at once.
    for (const session of sessions) {
      rows.push({
        sheet: await this.sheet(doc, section, session, signatories.academicHead),
        ...printedMeeting(session, section),
      })
    }
    drawMonthlyForm(doc, head, {
      semester: section.semester,
      month: options.month,
      facultyName: section.teacher.printedName ?? section.teacher.fullName,
      dateSubmitted: options.dateSubmitted ?? today,
      rows,
      reviewerName: signatories.academicHead,
      approverName: signatories.campusDirector,
      attachSheets: options.attachSheets,
    })
    return {
      filename: fileName('monitoring-form', section.subject.code, section.section, options.month),
      contentType: 'application/pdf',
      body: await finish(),
    }
  }

  private async sheet(
    doc: PDFKit.PDFDocument,
    section: FormSection,
    session: FormSession,
    receivedByName: string | null,
  ): Promise<SheetData> {
    const online = wasOnline(session)
    const meeting = printedMeeting(session, section)
    const photos = await Promise.all(session.proofsOfClass.map((proof) => this.openPhoto(doc, proof)))
    return {
      semester: section.semester,
      facultyName: section.teacher.printedName ?? section.teacher.fullName,
      courseDescription: section.subject.name,
      courseCode: section.subject.code,
      courseSection: courseSectionLabel(section.course, section.section),
      date: session.date,
      startTime: session.startTime,
      endTime: session.endTime,
      room: online ? `${meeting.platform ?? 'Online class'} (Online)` : (session.room ?? section.room),
      online,
      activities: session.activities,
      teachingStrategy: session.teachingStrategy,
      students: sheetRoster(section.enrollments, session.attendanceRecords, session.date).map((row) => ({
        number: row.number,
        name: row.name,
        // Times follow how attendance was taken; "held online" only changes the delivery printed above.
        entry: attendanceEntry(row.record, session.mode === 'online'),
      })),
      photos,
      receivedByName,
    }
  }

  private async openPhoto(
    doc: PDFKit.PDFDocument,
    proof: { id: string; photoUrl: string },
  ): Promise<SheetPhoto | null> {
    try {
      const stored = await this.storage.read(proof.photoUrl)
      const opener = doc as unknown as { openImage(source: Buffer): SheetPhoto }
      return opener.openImage(stored.buffer)
    } catch (error) {
      this.logger.warn(`Photo ${proof.id} could not be placed on a monitoring form: ${String(error)}`)
      return null
    }
  }

  private async findSession(sessionId: string): Promise<FormSession> {
    const session = await this.prisma.session.findUnique({ where: { id: sessionId }, select: sessionSelect })
    if (!session) throw new NotFoundException('Session not found')
    return session
  }

  private monthSessions(sectionId: string, month: string): Promise<FormSession[]> {
    return this.prisma.session.findMany({
      where: { sectionId, date: { gte: `${month}-01`, lte: `${month}-31` } },
      select: sessionSelect,
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
    })
  }

  private async heldMonths(sectionId: string, today: string): Promise<string[]> {
    const sessions = await this.prisma.session.findMany({
      where: {
        sectionId,
        date: { lte: today },
        OR: [{ isActive: true }, { endedAt: { not: null } }, { attendanceRecords: { some: {} } }],
      },
      select: { date: true },
    })
    return [...new Set(sessions.map((session) => session.date.slice(0, 7)))].sort().reverse()
  }

  /** The section's professor, or an administrator whose scope includes it. */
  private async readableSection(user: RequestUser, sectionId: string): Promise<FormSection> {
    const section = await this.prisma.section.findUnique({ where: { id: sectionId }, select: sectionSelect })
    if (!section) throw new NotFoundException('Section not found')
    if (user.role === 'teacher' && section.teacherId === user.id) return section
    if (user.role === 'super_admin' && (await adminSectionInScope(user, sectionId, this.prisma))) return section
    throw new ForbiddenException('Monitoring forms are for the section’s professor and administrators')
  }

  private async ownSection(user: RequestUser, sectionId: string): Promise<void> {
    const section = await this.prisma.section.findUnique({ where: { id: sectionId }, select: { teacherId: true } })
    if (!section) throw new NotFoundException('Section not found')
    if (user.role !== 'teacher' || section.teacherId !== user.id) {
      throw new ForbiddenException('Only the section’s professor can change what its forms say')
    }
  }

  private async settings(keys: string[]) {
    const rows = await this.prisma.institutionSetting.findMany({
      where: { key: { in: keys } },
      select: { key: true, value: true },
    })
    return new Map(rows.map((row) => [row.key, row.value.trim()]))
  }

  private async letterhead(): Promise<Letterhead> {
    const values = await this.settings([INSTITUTION_NAME_KEY, INSTITUTION_CAMPUS_KEY])
    const branding = resolveBranding({
      name: values.get(INSTITUTION_NAME_KEY),
      campus: values.get(INSTITUTION_CAMPUS_KEY),
    })
    return { institution: branding.name, campus: campusHeading(branding.campus) }
  }

  private async signatories() {
    const values = await this.settings([FORM_ACADEMIC_HEAD_SETTING, FORM_CAMPUS_DIRECTOR_SETTING])
    return {
      academicHead: values.get(FORM_ACADEMIC_HEAD_SETTING) || null,
      campusDirector: values.get(FORM_CAMPUS_DIRECTOR_SETTING) || null,
    }
  }
}

function fileName(...parts: string[]): string {
  const safe = parts.map(
    (part) =>
      part
        .normalize('NFKD')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/-{2,}/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'untitled',
  )
  return `${safe.join('-')}.pdf`
}
