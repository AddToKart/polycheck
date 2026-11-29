import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { randomUUID } from 'node:crypto'
import {
  AI_SHEET_NOTICE_VERSION,
  AI_SHEET_READING_SETTING,
  ATTENDANCE_IMPORT_LIMITS as LIMITS,
  type AttendanceImportCapabilities,
  type AttendanceImportPageReading,
} from '@polycheck/shared'
import { campusDayWindow } from '../ai/ai-limits'
import { AiProviderService, type AiVisionConfig } from '../ai/ai-provider.service'
import { RedisService } from '../infrastructure/redis.service'
import { PrismaService } from '../prisma/prisma.service'
import { SettingsService } from '../settings/settings.service'
import { mergeReadings, parseSheetReply, SHEET_PROMPT, SheetReadingError, type SheetTranscript } from './logic/reading'

const DEFAULT_PAGES_PER_DAY = 30
const DEFAULT_TIMEOUT_MS = 90_000
const DEFAULT_MAX_OUTPUT_TOKENS = 12_000

const OFF_REASON = 'Your administrator has not turned on AI reading of sheets. Use Excel, CSV or a PDF with text.'
const AI_OFF_REASON = 'Your administrator has turned the AI features off.'
const SETUP_REASON = 'AI reading is not set up yet. Ask your administrator to finish it in Institution Settings.'

type Availability = { config: AiVisionConfig } | { reason: string }

const IMAGE_PATTERN = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/

/** The picture must be what it claims to be before it leaves the server. */
export function assertSheetImage(dataUrl: string): void {
  const match = IMAGE_PATTERN.exec(dataUrl)
  if (!match) throw new BadRequestException('Send the page as a JPEG, PNG or WebP picture.')
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > LIMITS.imageBytes) {
    throw new BadRequestException('That picture is too large. Crop to the table and try again.')
  }
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  const png = bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  const webp = bytes.subarray(0, 4).toString('latin1') === 'RIFF' && bytes.subarray(8, 12).toString('latin1') === 'WEBP'
  const matchesType = (match[1] === 'jpeg' && jpeg) || (match[1] === 'png' && png) || (match[1] === 'webp' && webp)
  if (!matchesType) throw new BadRequestException('That file is not the picture it claims to be.')
}

@Injectable()
export class SheetReadingService {
  private readonly logger = new Logger(SheetReadingService.name)

  constructor(
    private readonly provider: AiProviderService,
    private readonly settings: SettingsService,
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async capabilities(teacherId: string): Promise<AttendanceImportCapabilities> {
    const availability = await this.availability()
    const pagesPerDay = this.pagesPerDay()
    const pagesUsedToday = Math.min(pagesPerDay, await this.redis.readRateLimit(this.usageKey(teacherId)))
    return {
      noticeVersion: AI_SHEET_NOTICE_VERSION,
      aiReading:
        'config' in availability
          ? {
              enabled: true,
              provider: this.provider.hostOf(availability.config.baseUrl),
              model: availability.config.model,
              pagesPerDay,
              pagesUsedToday,
            }
          : { enabled: false, reason: availability.reason, pagesPerDay, pagesUsedToday },
    }
  }

  /** The model that would read a page now, recorded with an import made from scans. */
  async currentModel(): Promise<string | null> {
    const availability = await this.availability()
    return 'config' in availability ? availability.config.model : null
  }

  async readPage(
    teacher: { id: string; role: string },
    sectionId: string,
    input: { imageDataUrl: string; pageNumber: number; noticeVersion: string },
  ): Promise<AttendanceImportPageReading> {
    if (input.noticeVersion !== AI_SHEET_NOTICE_VERSION) {
      throw new ConflictException({
        message: 'The notice about AI reading changed. Update the app or reload the page, then read it again.',
        code: 'ai_sheet_notice_outdated',
      })
    }
    const availability = await this.availability()
    if (!('config' in availability)) throw new ForbiddenException(availability.reason)
    assertSheetImage(input.imageDataUrl)

    const lockKey = `attendance-import:reading:${teacher.id}`
    const lock = await this.redis.acquireLock(lockKey, 120)
    if (!lock) throw new ConflictException('A page is already being read. Wait for it to finish.')
    try {
      const usageKey = this.usageKey(teacher.id)
      const window = campusDayWindow()
      const secondsLeft = Math.max(60, Math.ceil((Date.parse(window.resetsAt) - Date.now()) / 1000))
      const pagesPerDay = this.pagesPerDay()
      if (!(await this.redis.consumeRateLimit(usageKey, pagesPerDay, secondsLeft))) {
        await this.redis.releaseRateLimit(usageKey)
        throw new HttpException(
          `You reached today's limit of ${pagesPerDay} AI-read pages. Try again tomorrow.`,
          HttpStatus.TOO_MANY_REQUESTS,
        )
      }
      try {
        const reading = await this.readTwice(availability.config, input.imageDataUrl)
        const pagesUsedToday = await this.redis.readRateLimit(usageKey)
        await this.audit(teacher, sectionId, availability.config, input.pageNumber, {
          rows: Math.max(0, reading.rows.length - 1),
          unclearCells: reading.unclearCells.length,
          noticeVersion: input.noticeVersion,
        })
        return {
          table: { id: `page-${input.pageNumber}`, label: `Page ${input.pageNumber}`, rows: reading.rows },
          unclearCells: reading.unclearCells,
          warnings: reading.warnings,
          model: availability.config.model,
          provider: this.provider.hostOf(availability.config.baseUrl),
          pagesUsedToday,
          pagesPerDay,
        }
      } catch (error) {
        // A page that gave no result does not count against the day.
        await this.redis.releaseRateLimit(usageKey)
        throw error
      }
    } finally {
      await this.redis.releaseLock(lockKey, lock)
    }
  }

  private async readTwice(config: AiVisionConfig, imageDataUrl: string) {
    // Two separate conversations, so the second reading cannot copy the first.
    const attempts = await Promise.allSettled([
      this.transcribe(config, imageDataUrl),
      this.transcribe(config, imageDataUrl),
    ])
    const failure = attempts.find((attempt): attempt is PromiseRejectedResult => attempt.status === 'rejected')
    // One reading alone would skip the comparison, so both must succeed.
    if (failure) throw this.describe(failure.reason)
    const [first, second] = attempts.map((attempt) => (attempt as PromiseFulfilledResult<SheetTranscript>).value)
    try {
      return mergeReadings(first, second)
    } catch (error) {
      throw this.describe(error)
    }
  }

  private async transcribe(config: AiVisionConfig, imageDataUrl: string): Promise<SheetTranscript> {
    const reply = await this.provider.completeOnce(
      config,
      [
        { role: 'system', content: SHEET_PROMPT },
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Transcribe this attendance sheet.' },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
      {
        maxOutputTokens: this.number('AI_SHEET_MAX_OUTPUT_TOKENS', DEFAULT_MAX_OUTPUT_TOKENS),
        timeoutMs: this.number('AI_SHEET_TIMEOUT_MS', DEFAULT_TIMEOUT_MS),
        sessionId: randomUUID(),
      },
    )
    if (reply.truncated) {
      throw new SheetReadingError('The page holds too much to read at once. Crop it into two halves and read each.')
    }
    return parseSheetReply(reply.content)
  }

  private describe(error: unknown): Error {
    if (error instanceof SheetReadingError) {
      return new BadRequestException({ message: error.message, code: 'sheet_unreadable' })
    }
    if (error instanceof HttpException) {
      return new ServiceUnavailableException(
        `${error.message}. If this keeps happening, the chosen model may not read images.`,
      )
    }
    this.logger.error(`Sheet reading failed: ${error instanceof Error ? error.message : String(error)}`)
    return new ServiceUnavailableException('The AI service is temporarily unavailable')
  }

  private async availability(): Promise<Availability> {
    const [master, sheets] = await Promise.all([
      this.settings.getBoolean('ai_assistant_enabled', true),
      this.settings.getBoolean(AI_SHEET_READING_SETTING, false),
    ])
    if (!sheets) return { reason: OFF_REASON }
    if (!master) return { reason: AI_OFF_REASON }
    const resolved = await this.provider.resolveVisionConfig()
    return 'config' in resolved ? { config: resolved.config } : { reason: SETUP_REASON }
  }

  private usageKey(teacherId: string): string {
    return `attendance-import:pages:${teacherId}:${campusDayWindow().day}`
  }

  private pagesPerDay(): number {
    return this.number('AI_SHEET_PAGES_PER_DAY', DEFAULT_PAGES_PER_DAY)
  }

  private number(key: string, fallback: number): number {
    const value = Number(this.config.get(key))
    return Number.isInteger(value) && value > 0 ? value : fallback
  }

  /** Counts, model and host only: never the picture or what was written on it. */
  private async audit(
    teacher: { id: string; role: string },
    sectionId: string,
    config: AiVisionConfig,
    pageNumber: number,
    details: { rows: number; unclearCells: number; noticeVersion: string },
  ) {
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: teacher.id,
          actorRole: teacher.role,
          action: 'attendance.import.page_read',
          entityType: 'section',
          entityId: sectionId,
          metadata: {
            pageNumber,
            provider: this.provider.hostOf(config.baseUrl),
            model: config.model,
            ...details,
          },
        },
      })
    } catch (error) {
      this.logger.warn(`Could not record the page-read audit: ${error instanceof Error ? error.message : error}`)
    }
  }
}
