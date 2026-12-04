import { Body, Controller, Get, HttpCode, Post, Req, Request } from '@nestjs/common'
import { SkipThrottle } from '@nestjs/throttler'
import type { Request as ExpressRequest } from 'express'
import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator'
import { AllowPendingMfaSetup } from '../common/decorators/allow-pending-mfa-setup.decorator'
import { Public } from '../common/decorators/public.decorator'
import { Roles } from '../common/decorators/roles.decorator'
import { Trim } from '../common/dto/trim'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { MfaService } from './mfa.service'

export class MfaCodeDto {
  @Trim() @IsString() @IsNotEmpty() @MaxLength(20) code!: string
}

export class MfaEmailCodeDto {
  @IsString() @IsNotEmpty() @MaxLength(128) mfaToken!: string
}

export class MfaResetDto {
  @Trim() @IsString() @MinLength(5) @MaxLength(300) reason!: string
}

/** Two-step sign-in for the signed-in staff account, plus the public email-code step of sign-in. */
@Controller('auth/mfa')
export class MfaController {
  constructor(private readonly mfa: MfaService) {}

  @Roles('teacher', 'super_admin')
  @AllowPendingMfaSetup()
  @Get()
  status(@Request() req: AuthenticatedRequest) {
    return this.mfa.status(req.user)
  }

  @Roles('teacher', 'super_admin')
  @AllowPendingMfaSetup()
  @HttpCode(200)
  @Post('setup')
  setup(@Request() req: AuthenticatedRequest) {
    return this.mfa.startSetup(req.user)
  }

  @Roles('teacher', 'super_admin')
  @AllowPendingMfaSetup()
  @HttpCode(200)
  @Post('enable')
  enable(@Request() req: AuthenticatedRequest, @Body() dto: MfaCodeDto) {
    return this.mfa.enable(req.user, dto.code)
  }

  @Roles('teacher', 'super_admin')
  @HttpCode(200)
  @Post('disable')
  disable(@Request() req: AuthenticatedRequest, @Body() dto: MfaCodeDto) {
    return this.mfa.disable(req.user, dto.code)
  }

  @Roles('teacher', 'super_admin')
  @HttpCode(200)
  @Post('backup-codes')
  regenerate(@Request() req: AuthenticatedRequest, @Body() dto: MfaCodeDto) {
    return this.mfa.regenerateBackupCodes(req.user, dto.code)
  }

  /** Abuse limits live in the service (per IP, per account) because the global limiter skips public routes. */
  @Public()
  @SkipThrottle()
  @HttpCode(200)
  @Post('email-code')
  emailCode(@Body() dto: MfaEmailCodeDto, @Req() req: ExpressRequest) {
    return this.mfa.requestEmailCode(dto.mfaToken, req.ip)
  }
}
