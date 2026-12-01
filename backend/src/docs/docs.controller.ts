import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Param,
  Query,
  Request,
  Res,
  StreamableFile,
} from '@nestjs/common'
import type { Response } from 'express'
import { Roles } from '../common/decorators/roles.decorator'
import { RequireDesignation } from '../common/decorators/require-designation.decorator'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import type { SectionAttendanceRange } from './docs.service'
import { DocsService } from './docs.service'
import { EvidenceDocsService } from './evidence-docs.service'
import {
  ATTENDANCE_EXPORT_DETAILS,
  ATTENDANCE_EXPORT_LAYOUTS,
  ATTENDANCE_EXPORT_PRESETS,
  CLASS_RECORD_LAYOUTS,
  PHOTO_REPORT_SESSION_LIMIT,
  type ClassRecordLayout,
  type AttendanceExportDetail,
  type AttendanceExportLayout,
  type AttendanceExportOptions,
} from '@polycheck/shared'

const MAX_IDENTIFIER_LENGTH = 128
const MASTER_LIST_FORMATS = ['pdf', 'docx', 'csv'] as const
const SESSION_ATTENDANCE_FORMATS = ['csv', 'pdf'] as const
const SECTION_ATTENDANCE_FORMATS = ['csv', 'pdf'] as const
const SECTION_ATTENDANCE_RANGES = ['7', '30', 'all'] as const
const DPO_SUMMARY_FORMATS = ['pdf', 'docx'] as const
const CLASS_RECORD_FORMATS = ['pdf', 'docx', 'csv'] as const
const AT_RISK_NOTICE_FORMATS = ['pdf', 'docx'] as const

@Controller('docs')
export class DocsController {
  constructor(
    private readonly docs: DocsService,
    private readonly evidence: EvidenceDocsService,
  ) {}

  /** A section's held classes and how many photos each has, for choosing what goes in the photo PDF. */
  @Get('proof-photos/sessions')
  @Roles('teacher', 'super_admin', 'student')
  proofPhotoSessions(@Request() req: AuthenticatedRequest, @Query('sectionId') sectionId?: string) {
    assertIdentifier(sectionId ?? '', 'sectionId')
    return this.evidence.photoSessions(req.user, sectionId!)
  }

  /** Class photos with their time stamps as one PDF: professor, administrator or the section QAC. */
  @Get('proof-photos')
  @Roles('teacher', 'super_admin', 'student')
  async proofPhotos(
    @Request() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Query('sessionId') sessionId?: string,
    @Query('sectionId') sectionId?: string,
    @Query('subjectId') subjectId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('sessionIds') sessionIds?: string,
  ): Promise<StreamableFile> {
    for (const [value, label] of [
      [sessionId, 'sessionId'],
      [sectionId, 'sectionId'],
      [subjectId, 'subjectId'],
    ] as const) {
      if (value !== undefined) assertIdentifier(value, label)
    }
    const document = await this.evidence.proofPhotos(req.user, {
      sessionId,
      sectionId,
      subjectId,
      from: parseDateQuery(from, 'from'),
      to: parseDateQuery(to, 'to'),
      ...(parseSessionIds(sessionIds) ? { sessionIds: parseSessionIds(sessionIds) } : {}),
    })
    return sendAttachment(response, document)
  }

  /** Every attendance record of a subject, kept before it is deleted for good. */
  @Get('subject-attendance/:subjectId')
  @Roles('teacher', 'super_admin')
  async subjectAttendance(
    @Request() req: AuthenticatedRequest,
    @Param('subjectId') subjectId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    assertIdentifier(subjectId, 'subjectId')
    return sendAttachment(response, await this.evidence.subjectAttendance(req.user, subjectId))
  }

  /** Section attendance report: per-date rows + per-student calculations over a range. */
  @Get('section-attendance/:sectionId')
  @Header('Cache-Control', 'private, no-store')
  @Roles('teacher', 'super_admin')
  async sectionAttendance(
    @Request() req: AuthenticatedRequest,
    @Param('sectionId') sectionId: string,
    @Res({ passthrough: true }) response: Response,
    @Query('format') format?: string,
    @Query('range') range?: string,
    @Query('layout') layout?: string,
    @Query('details') details?: string,
  ): Promise<StreamableFile> {
    assertIdentifier(sectionId, 'sectionId')
    const type = parseFormat(format, SECTION_ATTENDANCE_FORMATS, 'pdf')
    const period = parseRange(range)
    const options = parseAttendanceExportOptions(layout, details)
    const document = options
      ? await this.docs.sectionAttendance(req.user, sectionId, type, period, options)
      : await this.docs.sectionAttendance(req.user, sectionId, type, period)
    return sendAttachment(response, document)
  }

  @Get('section-attendance/:sectionId/preview')
  @Roles('teacher', 'super_admin')
  sectionAttendancePreview(
    @Request() req: AuthenticatedRequest,
    @Param('sectionId') sectionId: string,
    @Res({ passthrough: true }) response: Response,
    @Query('range') range?: string,
    @Query('layout') layout?: string,
    @Query('details') details?: string,
  ) {
    assertIdentifier(sectionId, 'sectionId')
    response.setHeader('Cache-Control', 'private, no-store')
    return this.docs.sectionAttendancePreview(
      req.user,
      sectionId,
      parseRange(range),
      parseAttendanceExportOptions(layout, details) ?? ATTENDANCE_EXPORT_PRESETS[1].options,
    )
  }

  @Get('master-list/:sectionId')
  @Roles('teacher', 'super_admin')
  async masterList(
    @Request() req: AuthenticatedRequest,
    @Param('sectionId') sectionId: string,
    @Res({ passthrough: true }) response: Response,
    @Query('format') format?: string,
  ): Promise<StreamableFile> {
    assertIdentifier(sectionId, 'sectionId')
    const document = await this.docs.masterList(req.user, sectionId, parseFormat(format, MASTER_LIST_FORMATS, 'pdf'))
    return sendAttachment(response, document)
  }

  @Get('session-attendance/:sessionId')
  @Roles('teacher', 'super_admin')
  async sessionAttendance(
    @Request() req: AuthenticatedRequest,
    @Param('sessionId') sessionId: string,
    @Res({ passthrough: true }) response: Response,
    @Query('format') format?: string,
  ): Promise<StreamableFile> {
    assertIdentifier(sessionId, 'sessionId')
    const document = await this.docs.sessionAttendance(
      req.user,
      sessionId,
      parseFormat(format, SESSION_ATTENDANCE_FORMATS, 'csv'),
    )
    return sendAttachment(response, document)
  }

  /**
   * F6: RA 10173 DPO one-pager. Same widening as the maintenance PUT: plain
   * teachers need the IT-coordinator designation; super admins pass directly.
   */
  @Get('dpo-summary')
  @Roles('teacher', 'super_admin')
  @RequireDesignation('it_operations')
  async dpoSummary(
    @Request() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Query('format') format?: string,
  ): Promise<StreamableFile> {
    const document = await this.docs.dpoSummary(req.user, parseFormat(format, DPO_SUMMARY_FORMATS, 'pdf'))
    return sendAttachment(response, document)
  }

  /**
   * F4: official class record. Owning teacher, academic-oversight
   * department head (department-pinned), or a scoped super admin.
   */
  @Get('class-record/:sectionId')
  @Roles('teacher', 'super_admin')
  async classRecord(
    @Request() req: AuthenticatedRequest,
    @Param('sectionId') sectionId: string,
    @Res({ passthrough: true }) response: Response,
    @Query('format') format?: string,
    @Query('from') from?: string,
    @Query('layout') layout?: string,
  ): Promise<StreamableFile> {
    assertIdentifier(sectionId, 'sectionId')
    const document = await this.docs.classRecord(
      req.user,
      sectionId,
      parseFormat(format, CLASS_RECORD_FORMATS, 'pdf'),
      parseFromOverride(from),
      parseClassRecordLayout(layout),
    )
    return sendAttachment(response, document)
  }

  /**
   * F5: the official CHED "Notice of Impending Drop" slip. Same parties as the
   * referral read scope (owning teacher / department head / scoped super admin).
   */
  @Get('at-risk-notice/:referralId')
  @Roles('teacher', 'super_admin')
  async atRiskNotice(
    @Request() req: AuthenticatedRequest,
    @Param('referralId') referralId: string,
    @Res({ passthrough: true }) response: Response,
    @Query('format') format?: string,
  ): Promise<StreamableFile> {
    assertIdentifier(referralId, 'referralId')
    const document = await this.docs.atRiskNotice(
      req.user,
      referralId,
      parseFormat(format, AT_RISK_NOTICE_FORMATS, 'pdf'),
    )
    return sendAttachment(response, document)
  }
}

function parseClassRecordLayout(value: string | undefined): ClassRecordLayout {
  if (value === undefined || value === '') return 'week'
  const found = CLASS_RECORD_LAYOUTS.find((layout) => layout.value === value)
  if (!found) {
    throw new BadRequestException(`layout must be one of: ${CLASS_RECORD_LAYOUTS.map((l) => l.value).join(', ')}`)
  }
  return found.value
}

function parseSessionIds(value: string | undefined): string[] | undefined {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string') throw new BadRequestException('sessionIds must be a list of class ids')
  const ids = [...new Set(value.split(',').filter(Boolean))]
  if (!ids.length || ids.length > PHOTO_REPORT_SESSION_LIMIT) {
    throw new BadRequestException(`Choose from 1 to ${PHOTO_REPORT_SESSION_LIMIT} classes`)
  }
  ids.forEach((id) => assertIdentifier(id, 'sessionIds'))
  return ids
}

function parseAttendanceExportOptions(
  layout: string | undefined,
  details: string | undefined,
): AttendanceExportOptions | undefined {
  if (layout === undefined && details === undefined) return undefined
  const selected = layout ?? 'date'
  if (!ATTENDANCE_EXPORT_LAYOUTS.some(({ value }) => value === selected)) {
    throw new BadRequestException('Unsupported attendance report layout')
  }
  if (details !== undefined && (typeof details !== 'string' || details.length > 100)) {
    throw new BadRequestException('Invalid attendance report details')
  }
  const parts = details === undefined ? ATTENDANCE_EXPORT_PRESETS[1].options.details : details ? details.split(',') : []
  if (parts.some((part) => !ATTENDANCE_EXPORT_DETAILS.some(({ value }) => value === part))) {
    throw new BadRequestException('Unsupported attendance report detail')
  }
  return { layout: selected as AttendanceExportLayout, details: [...new Set(parts)] as AttendanceExportDetail[] }
}

function assertIdentifier(value: string, label: string): void {
  if (!value || !value.trim() || value.length > MAX_IDENTIFIER_LENGTH) {
    throw new BadRequestException(`${label} must be 1-${MAX_IDENTIFIER_LENGTH} characters`)
  }
}

function parseFormat<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T {
  if (value === undefined || (typeof value === 'string' && value.trim() === '')) return fallback
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!(allowed as readonly string[]).includes(normalized)) {
    throw new BadRequestException(`format must be one of: ${allowed.join(', ')}`)
  }
  return normalized as T
}

function parseRange(value: string | undefined): SectionAttendanceRange {
  if (value === undefined || (typeof value === 'string' && value.trim() === '')) return 'all'
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!(SECTION_ATTENDANCE_RANGES as readonly string[]).includes(normalized)) {
    throw new BadRequestException(`range must be one of: ${SECTION_ATTENDANCE_RANGES.join(', ')}`)
  }
  return normalized as SectionAttendanceRange
}

function parseDateQuery(value: string | undefined, label: string): string | undefined {
  if (value === undefined || value.trim() === '') return undefined
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    throw new BadRequestException(`${label} must be an ISO calendar date formatted as YYYY-MM-DD`)
  }
  return value.trim()
}

/** Week-1 anchor override; absent or empty keeps the earliest-session anchor. */
function parseFromOverride(value: string | undefined): string | null {
  if (value === undefined || value.trim() === '') return null
  const datePattern = /^\d{4}-\d{2}-\d{2}$/.exec(value.trim())
  if (!datePattern) throw new BadRequestException('from must be an ISO calendar date formatted as YYYY-MM-DD')
  return value.trim()
}

function sendAttachment(
  response: Response,
  document: { filename: string; contentType: string; body: Buffer },
): StreamableFile {
  response.setHeader('Content-Type', document.contentType)
  response.setHeader('Content-Disposition', `attachment; filename="${document.filename}"`)
  response.setHeader('Content-Length', document.body.length)
  return new StreamableFile(document.body)
}
