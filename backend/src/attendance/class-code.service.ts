import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { codeEntryAllowed, decodeTokenPayload, normalizeShortClassCode, shortClassCodeRaw } from '@polycheck/shared'
import type { RequestUser } from '../auth/authenticated-principal'
import { RedisService } from '../infrastructure/redis.service'
import { PrismaService } from '../prisma/prisma.service'

const ATTEMPTS = 20
const WINDOW_SECONDS = 10 * 60

/**
 * Turns the short class code a student typed (such as `K7MQ-2XPA`, see `shared/src/utils/short-class-code.ts`) back
 * into the class's QR text, which the student's app then submits as a typed check-in. Only the student's own running
 * classes are searched, and the same typing rules as the check-in apply, so this gives nothing a typed check-in would
 * not. The check-in itself (class area, time window, PIN) is still decided by the normal scan.
 */
@Injectable()
export class ClassCodeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async resolve(user: RequestUser, input: string): Promise<{ token: string }> {
    const code = normalizeShortClassCode(input ?? '')
    if (!code) {
      throw new BadRequestException({
        code: 'class_code_invalid',
        message: 'A class code has 8 letters and digits, like K7MQ-2XPA.',
      })
    }
    const allowed = await this.redis.consumeRateLimit(`class-code:${user.id}`, ATTEMPTS, WINDOW_SECONDS)
    if (!allowed) {
      throw new HttpException(
        { code: 'rate_limited', message: 'Too many codes tried. Wait a few minutes, or scan the QR code.' },
        HttpStatus.TOO_MANY_REQUESTS,
      )
    }
    const sessions = await this.prisma.session.findMany({
      where: {
        endedAt: null,
        OR: [{ qrToken: { not: null } }, { startQrToken: { not: null } }, { endQrToken: { not: null } }],
        section: { enrollments: { some: { studentId: user.id } } },
      },
      select: { qrToken: true, startQrToken: true, endQrToken: true },
    })
    const token = sessions
      .flatMap((session) => [session.qrToken, session.startQrToken, session.endQrToken])
      .find((candidate): candidate is string => Boolean(candidate) && shortClassCodeRaw(candidate!) === code)
    if (!token) {
      throw new NotFoundException({
        code: 'class_code_not_found',
        message:
          'None of your running classes has this code. Check the code on your professor’s screen, or scan the QR code.',
      })
    }
    const payload = decodeTokenPayload(token)
    if (!payload || !codeEntryAllowed(payload)) {
      throw new ForbiddenException({
        code: 'code_entry_not_allowed',
        message:
          'Your professor did not allow typing the code for this class. Scan the QR code on the screen with the camera.',
      })
    }
    if (payload.mode !== 'online') {
      const row = await this.prisma.institutionSetting.findUnique({
        where: { key: 'allow_code_entry' },
        select: { value: true },
      })
      if (row && row.value !== 'true') {
        throw new ForbiddenException({
          code: 'code_entry_off',
          message: 'Typing the code is turned off. Scan the QR code on the screen with the camera.',
        })
      }
    }
    return { token }
  }
}
