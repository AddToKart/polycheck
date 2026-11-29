import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Request,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import {
  ATTENDANCE_IMPORT_LIMITS,
  AttendanceImportAnalyzeSchema,
  AttendanceImportPlanSchema,
  AttendanceImportReadPageSchema,
  AttendanceImportSaveSchema,
  type AttendanceImportPlan,
} from '@polycheck/shared'
import { ReadOnlyRequest } from '../common/decorators/read-only-request.decorator'
import { Roles } from '../common/decorators/roles.decorator'
import { BlocksArchivedSubject } from '../common/guards/archived-subject.guard'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { RedisService } from '../infrastructure/redis.service'
import { AttendanceImportService } from './attendance-import.service'
import { FileReaderService } from './readers/file-reader.service'
import { SheetReadingService } from './sheet-reading.service'

const FILE_READS_PER_WINDOW = 30
const FILE_READ_WINDOW_SECONDS = 600

interface UploadedSheet {
  buffer: Buffer
  originalname: string
}

interface Schema<T> {
  safeParse(
    value: unknown,
  ): { success: true; data: T } | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } }
}

function parse<T>(schema: Schema<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (result.success) return result.data
  const issue = result.error.issues[0]
  throw new BadRequestException(`${issue.path.join('.') || 'request'}: ${issue.message}`)
}

/** Browsers and phones send the name as UTF-8, which the upload parser reads as Latin-1. */
export function uploadedFileName(name: string): string {
  const decoded = Buffer.from(name, 'latin1').toString('utf8')
  const chosen = decoded.includes('�') ? name : decoded
  return (chosen.split(/[\\/]/).pop() ?? '').trim().slice(-200) || 'sheet'
}

/**
 * Importing a professor's own attendance sheet. Bodies are checked with the shared schemas, and every write
 * is refused for an archived subject. Nothing uploaded is kept.
 */
@Controller('attendance-import/:sectionId')
@Roles('teacher')
export class AttendanceImportController {
  constructor(
    private readonly imports: AttendanceImportService,
    private readonly reader: FileReaderService,
    private readonly sheets: SheetReadingService,
    private readonly redis: RedisService,
  ) {}

  @Get('capabilities')
  async capabilities(@Param('sectionId') sectionId: string, @Request() req: AuthenticatedRequest) {
    await this.imports.requireOwnSection(sectionId, req.user)
    return this.sheets.capabilities(req.user.id)
  }

  @Post('file')
  @BlocksArchivedSubject('section', 'params.sectionId')
  // No disk storage: the file stays in memory and is gone when the request ends.
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: ATTENDANCE_IMPORT_LIMITS.fileBytes, files: 1, fields: 2 } }),
  )
  async readFile(
    @Param('sectionId') sectionId: string,
    @Request() req: AuthenticatedRequest,
    @UploadedFile() file?: UploadedSheet,
  ) {
    await this.imports.requireOwnSection(sectionId, req.user)
    if (!file) throw new BadRequestException('Choose a file to import')
    const allowed = await this.redis.consumeRateLimit(
      `attendance-import:file:${req.user.id}`,
      FILE_READS_PER_WINDOW,
      FILE_READ_WINDOW_SECONDS,
    )
    if (!allowed) {
      throw new HttpException('Too many files in a short time. Try again shortly.', HttpStatus.TOO_MANY_REQUESTS)
    }
    return this.reader.read(file.buffer, uploadedFileName(file.originalname))
  }

  @Post('read-page')
  @BlocksArchivedSubject('section', 'params.sectionId')
  async readPage(
    @Param('sectionId') sectionId: string,
    @Request() req: AuthenticatedRequest,
    @Body() body: Record<string, unknown>,
  ) {
    await this.imports.requireOwnSection(sectionId, req.user)
    return this.sheets.readPage(req.user, sectionId, parse(AttendanceImportReadPageSchema, body))
  }

  @Post('analyze')
  @ReadOnlyRequest()
  @BlocksArchivedSubject('section', 'params.sectionId')
  analyze(
    @Param('sectionId') sectionId: string,
    @Request() req: AuthenticatedRequest,
    @Body() body: Record<string, unknown>,
  ) {
    return this.imports.analyze(sectionId, parse(AttendanceImportAnalyzeSchema, body), req.user)
  }

  @Post('preview')
  @ReadOnlyRequest()
  @BlocksArchivedSubject('section', 'params.sectionId')
  preview(
    @Param('sectionId') sectionId: string,
    @Request() req: AuthenticatedRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const plan = parse(AttendanceImportPlanSchema, body) as AttendanceImportPlan
    return this.imports.preview(sectionId, plan, req.user)
  }

  @Post('save')
  @BlocksArchivedSubject('section', 'params.sectionId')
  save(
    @Param('sectionId') sectionId: string,
    @Request() req: AuthenticatedRequest,
    @Body() body: Record<string, unknown>,
  ) {
    const { plan, checksum } = parse(AttendanceImportSaveSchema, body)
    return this.imports.save(sectionId, plan as AttendanceImportPlan, checksum, req.user)
  }

  @Get('history')
  history(@Param('sectionId') sectionId: string, @Request() req: AuthenticatedRequest) {
    return this.imports.history(sectionId, req.user)
  }

  @Post(':importId/undo')
  @BlocksArchivedSubject('section', 'params.sectionId')
  undo(
    @Param('sectionId') sectionId: string,
    @Param('importId') importId: string,
    @Request() req: AuthenticatedRequest,
  ) {
    return this.imports.undo(sectionId, importId, req.user)
  }
}
