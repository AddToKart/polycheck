import { Transform, Type } from 'class-transformer'
import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator'
import type { AtRiskSort, AttendanceStandingStatus } from '@polycheck/shared'
import { ReviewPageQueryDto } from '../../common/dto/review-page-query.dto'
import { SectionScopeQueryDto } from '../../common/dto/section-scope-query.dto'
import type { ExcuseDecision, ExcuseReason, ExcuseStatus, ReferralStatus } from '@polycheck/shared'

class DeviceSecurityEvidenceDto {
  @IsOptional() @IsBoolean() rootDetected?: boolean
  @IsOptional() @IsBoolean() hookDetected?: boolean
  @IsOptional() @IsBoolean() emulatorDetected?: boolean
}

class ScanEvidenceDto {
  @IsOptional() @IsString() @MaxLength(128) clientAttemptId?: string
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(10_000) accuracyMeters?: number
  @IsOptional() @IsDateString() locationCapturedAt?: string
  @IsOptional() @IsBoolean() mocked?: boolean
  @IsOptional() @IsIn(['camera', 'image', 'manual']) inputChannel?: 'camera' | 'image' | 'manual'
  @IsOptional() @Matches(/^\d{2,4}$/) pin?: string
  @IsOptional() @ValidateNested() @Type(() => DeviceSecurityEvidenceDto) deviceSecurity?: DeviceSecurityEvidenceDto
}

export class SubmitAttendanceDto extends ScanEvidenceDto {
  @IsString() @MaxLength(128) sessionId!: string
  @IsString() @MaxLength(128) sectionId!: string
  @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) latitude?: number
  @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) longitude?: number
  @IsOptional() @IsString() @MaxLength(128) deviceId?: string
  @IsString() @MinLength(80) @MaxLength(4096) qrToken!: string
  @IsOptional() @IsDateString() scannedAt?: string
}

export class ScanAttendanceDto extends ScanEvidenceDto {
  @IsString() @MaxLength(128) sessionId!: string
  @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat?: number
  @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lon?: number
  @IsOptional() @IsString() @MaxLength(128) deviceId?: string
  @IsString() @MinLength(80) @MaxLength(4096) qrToken!: string
  @IsOptional() @IsDateString() scannedAt?: string
}

// `pending` is a system pre-resolution state, never a teacher decision: a
// manual pending row on an online session is excluded from the resolver
// (`manuallySet: false`) and would stay pending forever (DD-B6).
export class UpdateAttendanceStatusDto {
  @IsIn(['present', 'late', 'absent', 'disputed', 'incomplete']) status!:
    'present' | 'late' | 'absent' | 'disputed' | 'incomplete'
}

export class CreateManualAttendanceDto {
  @IsString() @MaxLength(128) sessionId!: string
  @IsString() @MaxLength(128) sectionId!: string
  @IsString() @MaxLength(128) studentId!: string
  @IsIn(['present', 'late', 'absent', 'disputed', 'incomplete']) status!:
    'present' | 'late' | 'absent' | 'disputed' | 'incomplete'
}

export class AttendanceListQueryDto {
  @IsOptional() @IsString() @MaxLength(128) sessionId?: string
  @IsOptional() @IsString() @MaxLength(128) sectionId?: string
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate?: string
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(1000) limit?: number
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100_000) offset?: number
}

export class AttendanceReportQueryDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate?: string
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string
  @IsOptional() @IsString() @MaxLength(128) teacherId?: string
  @IsOptional() @IsString() @MaxLength(128) subjectId?: string
  @IsOptional() @IsString() @MaxLength(128) sectionId?: string
  @IsOptional() @IsString() @MaxLength(128) sessionId?: string
  @IsOptional() @IsString() @MaxLength(100) department?: string
  /** Course (program code) filter; narrows within the actor's scope, never widens it. */
  @IsOptional() @IsString() @MaxLength(30) course?: string
  /** `current`, `all`, or a term key. Without dates, a term covers the whole report window. */
  @IsOptional() @IsString() @MaxLength(80) term?: string
  @IsOptional() @IsIn(['in_person', 'online']) mode?: 'in_person' | 'online'
}

class ReportViewQueryDto extends AttendanceReportQueryDto {
  @IsOptional() @IsString() @MaxLength(100) search?: string
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100_000) page?: number
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100) pageSize?: number
}

export class ReportClassQueryDto extends ReportViewQueryDto {
  @IsOptional() @IsIn(['newest', 'oldest', 'lowest_rate']) sort?: 'newest' | 'oldest' | 'lowest_rate'
  @IsOptional() @IsIn(['running', 'ended', 'not_started']) state?: 'running' | 'ended' | 'not_started'
}

export class ReportStudentQueryDto extends ReportViewQueryDto {
  @IsOptional()
  @IsIn(['lowest_rate', 'most_absences', 'most_late', 'name'])
  sort?: 'lowest_rate' | 'most_absences' | 'most_late' | 'name'
  @IsOptional() @IsIn(['true', 'false']) belowOnly?: 'true' | 'false'
}

const EXCUSE_REASONS: ExcuseReason[] = [
  'medical',
  'family_emergency',
  'school_activity',
  'transportation',
  'bereavement',
  'other',
]
const EXCUSE_STATUSES: ExcuseStatus[] = ['requested', 'approved', 'rejected']
const EXCUSE_DECISIONS: ExcuseDecision[] = ['approve', 'reject']

export class RequestExcuseDto {
  @IsIn(EXCUSE_REASONS) reason!: ExcuseReason
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(10)
  @MaxLength(1_000)
  description!: string
  @IsOptional() @IsString() @MaxLength(7_000_000) evidenceData?: string
}

export class DecideExcuseDto {
  @IsIn(EXCUSE_DECISIONS) decision!: ExcuseDecision
  @IsOptional() @IsString() @MaxLength(500) note?: string
}

export class ListExcusesQueryDto {
  @IsOptional() @IsIn(EXCUSE_STATUSES) status?: ExcuseStatus
  @IsOptional() @IsString() @MaxLength(128) sectionId?: string
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate?: string
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string
}

export class ExcusePageQueryDto extends ReviewPageQueryDto {
  @IsOptional() @IsString() @MaxLength(60) reason?: string
  @IsOptional() @IsIn(['with', 'without']) evidence?: 'with' | 'without'
}

export class AtRiskQueryDto {
  @IsOptional() @IsString() @MaxLength(128) sectionId?: string
  /** Course (program code) filter; narrows within the actor's scope, never widens it. */
  @IsOptional() @IsString() @MaxLength(30) course?: string
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number
}

export class AtRiskPageQueryDto extends SectionScopeQueryDto {
  @IsOptional()
  @IsIn(['below_threshold', 'at_risk', 'on_track', 'insufficient_data'])
  status?: AttendanceStandingStatus

  @IsOptional() @IsIn(['risk', 'name', 'rate']) sort?: AtRiskSort
}

const REFERRAL_STATUSES: ReferralStatus[] = ['generated', 'acknowledged', 'counseling_scheduled', 'resolved']

export class GenerateAtRiskReferralDto {
  @IsString() @MaxLength(128) studentId!: string
  @IsString() @MaxLength(128) sectionId!: string
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500)
  note?: string
}

export class AtRiskReferralQueryDto {
  @IsOptional() @IsIn(REFERRAL_STATUSES) status?: ReferralStatus
  @IsOptional() @IsString() @MaxLength(128) sectionId?: string
}

export class UpdateAtRiskReferralDto {
  @IsIn(REFERRAL_STATUSES) status!: ReferralStatus
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(500)
  note?: string
}
