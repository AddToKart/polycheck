import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, Req, Request } from '@nestjs/common'
import { Type } from 'class-transformer'
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator'
import type { Request as ExpressRequest } from 'express'
import type { ItAccountAction, ItDiagnostics } from '@polycheck/shared'
import { RequireDesignation } from '../common/decorators/require-designation.decorator'
import { Roles } from '../common/decorators/roles.decorator'
import { Trim } from '../common/dto/trim'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { ItAccountsService } from './it-accounts.service'
import { ItDiagnosticsService } from './it-diagnostics.service'
import { SystemHealthService } from './system-health.service'

class ItAccountQueryDto {
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string
  @IsOptional() @IsIn(['student', 'teacher']) role?: 'student' | 'teacher'
  @IsOptional() @IsIn(['active', 'disabled']) status?: 'active' | 'disabled'
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize?: number
}

class ItSessionQueryDto {
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string
  @IsOptional() @IsIn(['student', 'teacher', 'super_admin']) role?: 'student' | 'teacher' | 'super_admin'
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
  ) {}

  @Get('accounts')
  listAccounts(@Request() req: AuthenticatedRequest, @Query() query: ItAccountQueryDto) {
    return this.accounts.listAccounts(req.user, query)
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
