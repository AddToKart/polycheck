import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, Req, Request } from '@nestjs/common'
import { Transform, Type } from 'class-transformer'
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator'
import type { Request as ExpressRequest } from 'express'
import type { ItAccountAction, ItActivityKind, ItDiagnostics } from '@polycheck/shared'
import { RequireDesignation } from '../common/decorators/require-designation.decorator'
import { Roles } from '../common/decorators/roles.decorator'
import { Trim } from '../common/dto/trim'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { ItAccountsService } from './it-accounts.service'
import { ItDiagnosticsService } from './it-diagnostics.service'
import { ItInsightsService } from './it-insights.service'
import { SystemHealthService } from './system-health.service'

class ItAccountQueryDto {
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string
  @IsOptional() @IsIn(['student', 'teacher']) role?: 'student' | 'teacher'
  @IsOptional() @IsIn(['active', 'disabled']) status?: 'active' | 'disabled'
  @IsOptional() @IsIn(['yes', 'no']) signedIn?: 'yes' | 'no'
  @IsOptional() @IsIn(['on', 'off']) twoStep?: 'on' | 'off'
  @IsOptional() @IsIn(['must_change', 'invited']) setup?: 'must_change' | 'invited'
  @IsOptional() @Trim() @IsString() @MaxLength(30) program?: string
  @IsOptional() @IsIn(['name', 'newest', 'sessions']) sort?: 'name' | 'newest' | 'sessions'
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize?: number
}

class ItSessionQueryDto {
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string
  @IsOptional() @IsIn(['student', 'teacher', 'super_admin']) role?: 'student' | 'teacher' | 'super_admin'
  @IsOptional() @IsIn(['mobile', 'web', 'unknown']) device?: 'mobile' | 'web' | 'unknown'
  @IsOptional() @IsIn(['hour', 'day', 'week']) since?: 'hour' | 'day' | 'week'
  @IsOptional() @IsIn(['recent', 'quiet']) activity?: 'recent' | 'quiet'
  @IsOptional() @IsString() @MaxLength(64) userId?: string
  @IsOptional() @IsIn(['recent', 'newest', 'oldest', 'expiring']) sort?: 'recent' | 'newest' | 'oldest' | 'expiring'
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize?: number
}

class ItActivityQueryDto {
  @IsOptional()
  @IsIn(['disabled', 'enabled', 'signed_out', 'password_reset', 'session_ended'])
  kind?: ItActivityKind
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  mine?: boolean
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize?: number
}

class ItReasonDto {
  @Trim() @IsString() @MinLength(5) @MaxLength(300) reason!: string
}

const ACTIONS: Record<string, ItAccountAction> = {
  disable: 'disable',
  enable: 'enable',
  'sign-out': 'sign_out',
  'reset-password': 'reset_password',
}

/**
 * IT coordinator operations console. Gated by the `it_operations` designation (super admins pass too). Every
 * change needs a reason and is audited; see `ItAccountsService` for who may be changed.
 */
@Controller('it')
@Roles('teacher', 'super_admin')
@RequireDesignation('it_operations')
export class ItOperationsController {
  constructor(
    private readonly accounts: ItAccountsService,
    private readonly diagnostics: ItDiagnosticsService,
    private readonly health: SystemHealthService,
    private readonly insights: ItInsightsService,
  ) {}

  /** The figures at the top of the console. */
  @Get('overview')
  overview() {
    return this.insights.overview()
  }

  /** Changes made from the IT console, newest first. */
  @Get('activity')
  activity(@Request() req: AuthenticatedRequest, @Query() query: ItActivityQueryDto) {
    return this.insights.activity(req.user, query)
  }

  @Get('accounts')
  listAccounts(@Request() req: AuthenticatedRequest, @Query() query: ItAccountQueryDto) {
    return this.accounts.listAccounts(req.user, query)
  }

  /** One account: its details, every device signed in, and its recent history. */
  @Get('accounts/:id')
  account(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.insights.accountDetail(req.user, id)
  }

  @Post('accounts/:id/:action')
  @HttpCode(200)
  act(
    @Request() req: AuthenticatedRequest,
    @Req() raw: ExpressRequest,
    @Param('id') id: string,
    @Param('action') action: string,
    @Body() dto: ItReasonDto,
  ) {
    const known = ACTIONS[action]
    if (!known) throw new NotFoundException('Unknown action')
    return this.accounts.act(req.user, id, known, dto.reason, raw.ip)
  }

  @Get('sessions')
  listSessions(@Request() req: AuthenticatedRequest, @Query() query: ItSessionQueryDto) {
    return this.accounts.listSessions(req.user, query)
  }

  @Post('sessions/:id/end')
  @HttpCode(200)
  endSession(
    @Request() req: AuthenticatedRequest,
    @Req() raw: ExpressRequest,
    @Param('id') id: string,
    @Body() dto: ItReasonDto,
  ) {
    return this.accounts.endSession(req.user, id, dto.reason, raw.ip)
  }

  @Get('diagnostics')
  async getDiagnostics(): Promise<ItDiagnostics> {
    const [queues, mail, storage, instances, alerts] = await Promise.all([
      this.diagnostics.queues(),
      this.diagnostics.mail(),
      this.diagnostics.storage(),
      this.health.instances(),
      this.health.alerts(),
    ])
    return { generatedAt: new Date().toISOString(), queues, mail, storage, instances, alerts }
  }
}
