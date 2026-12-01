import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Request,
  Res,
  StreamableFile,
} from '@nestjs/common'
import type { Response } from 'express'
import { ClassDetailsSchema, MONITORING_MONTH_PATTERN, MonitoringFormSettingsSchema } from '@polycheck/shared'
import { Roles } from '../common/decorators/roles.decorator'
import { BlocksArchivedSubject } from '../common/guards/archived-subject.guard'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { MonitoringFormService, type FormDocument } from './monitoring-form.service'

interface Schema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } }
}

function parse<T>(schema: Schema<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  throw new BadRequestException(issue.message || `${issue.path.join('.') || 'request'} is not valid`)
}

function parseMonth(value: string | undefined): string | undefined {
  if (value === undefined || value === '') return undefined
  if (!MONITORING_MONTH_PATTERN.test(value)) throw new BadRequestException('month must be formatted as YYYY-MM')
  return value
}

function parseDate(value: string | undefined): string | undefined {
  if (value === undefined || value === '') return undefined
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00Z`) : null
  if (!parsed || Number.isNaN(parsed.getTime()) || !parsed.toISOString().startsWith(value)) {
    throw new BadRequestException('submitted must be a real date formatted as YYYY-MM-DD')
  }
  return value
}

/**
 * Class Monitoring Forms and the monthly Faculty Attendance Monitoring Form. Professors fill in and
 * download their own; administrators may only download.
 */
@Controller('monitoring-form')
@Roles('teacher', 'super_admin')
export class MonitoringFormController {
  constructor(private readonly forms: MonitoringFormService) {}

  @Get('sections/:sectionId')
  preview(@Param('sectionId') sectionId: string, @Request() req: AuthenticatedRequest, @Query('month') month?: string) {
    return this.forms.preview(req.user, sectionId, parseMonth(month))
  }

  @Patch('sections/:sectionId')
  @Roles('teacher')
  @BlocksArchivedSubject('section', 'params.sectionId')
  async saveSettings(
    @Param('sectionId') sectionId: string,
    @Request() req: AuthenticatedRequest,
    @Body() body: unknown,
  ) {
    await this.forms.saveSettings(req.user, sectionId, parse(MonitoringFormSettingsSchema, body))
    return { saved: true }
  }

  /** The month's classes as rows, with each online class's platform and link. */
  @Get('sections/:sectionId/csv')
  async monthlyCsv(
    @Param('sectionId') sectionId: string,
    @Request() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Query('month') month?: string,
  ) {
    const chosen = parseMonth(month)
    if (!chosen) throw new BadRequestException('Choose the month, formatted as YYYY-MM')
    return attachment(response, await this.forms.monthlySpreadsheet(req.user, sectionId, chosen))
  }

  @Get('sections/:sectionId/pdf')
  async monthlyPdf(
    @Param('sectionId') sectionId: string,
    @Request() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
    @Query('month') month?: string,
    @Query('submitted') submitted?: string,
    @Query('sheets') sheets?: string,
  ) {
    const chosen = parseMonth(month)
    if (!chosen) throw new BadRequestException('Choose the month, formatted as YYYY-MM')
    return attachment(
      response,
      await this.forms.monthlyForm(req.user, sectionId, {
        month: chosen,
        dateSubmitted: parseDate(submitted),
        attachSheets: sheets !== 'false',
      }),
    )
  }

  @Get('sessions/:sessionId')
  classDetails(@Param('sessionId') sessionId: string, @Request() req: AuthenticatedRequest) {
    return this.forms.classDetails(req.user, sessionId)
  }

  @Patch('sessions/:sessionId')
  @Roles('teacher')
  @BlocksArchivedSubject('session', 'params.sessionId')
  saveClassDetails(@Param('sessionId') sessionId: string, @Request() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.forms.saveClassDetails(req.user, sessionId, parse(ClassDetailsSchema, body))
  }

  @Get('sessions/:sessionId/pdf')
  async classPdf(
    @Param('sessionId') sessionId: string,
    @Request() req: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return attachment(response, await this.forms.classForm(req.user, sessionId))
  }
}

function attachment(response: Response, document: FormDocument): StreamableFile {
  response.setHeader('Content-Type', document.contentType)
  response.setHeader('Content-Disposition', `attachment; filename="${document.filename}"`)
  response.setHeader('Content-Length', document.body.length)
  return new StreamableFile(document.body)
}
