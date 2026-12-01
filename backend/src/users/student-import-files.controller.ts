import {
  BadRequestException,
  Controller,
  Header,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Request,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ATTENDANCE_IMPORT_LIMITS } from '@polycheck/shared'
import { detectFileKind, FileReaderService } from '../attendance-import/readers/file-reader.service'
import { Roles } from '../common/decorators/roles.decorator'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { RedisService } from '../infrastructure/redis.service'

@Controller('users/students/import')
@Roles('super_admin')
export class StudentImportFilesController {
  constructor(
    private readonly reader: FileReaderService,
    private readonly redis: RedisService,
  ) {}

  @Post('file')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'private, no-store')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: ATTENDANCE_IMPORT_LIMITS.fileBytes, files: 1, fields: 0 } }),
  )
  async readFile(
    @Request() req: AuthenticatedRequest,
    @UploadedFile() file?: { buffer: Buffer; originalname: string },
  ) {
    if (!file?.buffer.length) throw new BadRequestException('Choose a non-empty student list.')
    if (!(await this.redis.consumeRateLimit(`student-import:file:${req.user.id}`, 30, 600))) {
      throw new HttpException('Too many files in a short time. Try again shortly.', HttpStatus.TOO_MANY_REQUESTS)
    }
    const name = file.originalname.trim()
    const extension = name.match(/\.(csv|tsv|xlsx|pdf)$/i)?.[1].toLowerCase()
    if (extension) {
      const kind = detectFileKind(file.buffer, name)
      if (kind === (extension === 'tsv' ? 'csv' : extension)) {
        return this.reader.read(file.buffer, name, 'student-list')
      }
    }
    throw new BadRequestException('Choose a CSV, TSV, Excel (.xlsx) or text-based PDF student list.')
  }
}
