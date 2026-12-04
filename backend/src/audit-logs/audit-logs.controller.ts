import { Controller, Get, Logger, Post, Query, Request } from '@nestjs/common'
import { Type } from 'class-transformer'
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { AUDIT_CATEGORIES } from '@polycheck/shared'
import { Roles } from '../common/decorators/roles.decorator'
import { RequireDesignation } from '../common/decorators/require-designation.decorator'
import { LedgerService } from '../attendance/ledger.service'
import { PrismaService } from '../prisma/prisma.service'
import { AuditLogsService } from './audit-logs.service'
import { checkMetadata, finishCheck, lastCheck } from './tamper-check'

export class AuditLogQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 25
  @IsOptional() @IsString() @MaxLength(100) search?: string
  @IsOptional() @IsString() @MaxLength(100) action?: string
  @IsOptional() @IsIn(AUDIT_CATEGORIES.map((item) => item.key)) category?: string
  @IsOptional() @IsIn(['student', 'teacher', 'super_admin']) actorRole?: 'student' | 'teacher' | 'super_admin'
  @IsOptional() @IsIn(['initiated', 'succeeded', 'failed']) outcome?: 'initiated' | 'succeeded' | 'failed'
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate?: string
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string
  @IsOptional() @IsIn(['flagged', 'critical']) highlight?: 'flagged' | 'critical'
  @IsOptional() @IsIn(['true', 'false']) includeRoutine?: 'true' | 'false'
}

/**
 * Read-only for IT coordinators (designation `it_operations`): the people responsible for system integrity can
 * read the trail and check the attendance ledger, but nothing here changes data.
 */
@Controller('audit-logs')
@Roles('teacher', 'super_admin')
@RequireDesignation('it_operations')
export class AuditLogsController {
  private readonly logger = new Logger(AuditLogsController.name)

  constructor(
    private readonly auditLogs: AuditLogsService,
    private readonly ledger: LedgerService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @Roles('teacher', 'super_admin')
  @RequireDesignation('it_operations')
  list(@Request() req: AuthenticatedRequest, @Query() query: AuditLogQueryDto) {
    return this.auditLogs.list(req.user, query)
  }

  /**
   * The attendance tamper check: a read-only, idempotent re-scan of the record seals (F9/WF-LD11). The outcome is
   * audited fail-open per repo convention, with enough detail to show the last run again; the run itself never
   * mutates attendance rows.
   */
  @Post('ledger/verify')
  @Roles('teacher', 'super_admin')
  @RequireDesignation('it_operations')
  async verifyLedger(@Request() req: AuthenticatedRequest) {
    const startedAt = Date.now()
    const result = await finishCheck(this.prisma, await this.ledger.verifyLedger(this.prisma), startedAt)
    try {
      await this.prisma.auditLog.create({
        data: {
          actorId: req.user.id,
          actorRole: req.user.role,
          action: 'ledger.verified',
          entityType: 'audit',
          metadata: checkMetadata(result),
        },
      })
    } catch (error) {
      this.logger.warn(
        `Could not write ledger.verified audit row for ${req.user.id}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      )
    }
    return result
  }

  /** When the records were last checked, by whom, and what was found. `lastCheck` is null before the first run. */
  @Get('ledger/last')
  @Roles('teacher', 'super_admin')
  @RequireDesignation('it_operations')
  async lastLedgerCheck() {
    return { lastCheck: await lastCheck(this.prisma) }
  }
}
