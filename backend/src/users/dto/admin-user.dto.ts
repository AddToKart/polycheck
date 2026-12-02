import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Matches,
} from 'class-validator'
import { Type } from 'class-transformer'
import { IsStrongPassword } from '../../common/decorators/strong-password.decorator'
import { Trim } from '../../common/dto/trim'

/** A person's name has at least one letter in it. */
const PERSON_NAME = /\p{L}/u

export type AdminUserRole = 'super_admin' | 'teacher' | 'student'
export type AdminUserStatus = 'active' | 'inactive'
export type AssignableUserRole = 'teacher' | 'student'

/** Server-side filters + pagination for the super-admin user directory. */
export class AdminUserQueryDto {
  @IsOptional() @IsIn(['super_admin', 'teacher', 'student']) role?: AdminUserRole
  @IsOptional() @IsString() @MaxLength(100) q?: string
  @IsOptional() @IsString() @MaxLength(100) department?: string
  @IsOptional() @IsIn(['active', 'inactive']) status?: AdminUserStatus
  @IsOptional() @IsIn(['pending']) activation?: 'pending'
  @IsOptional() @IsString() @MaxLength(30) course?: string
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(8) yearLevel?: number
  @IsOptional() @IsString() @MaxLength(128) sectionId?: string
  @IsOptional() @IsString() @MaxLength(10) limit?: string
  @IsOptional() @IsString() @MaxLength(10) offset?: string
}

/** Whitelisted profile fields for PATCH /users/:id (Locked Decision 8). */
export class UpdateUserDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @Matches(PERSON_NAME, { message: 'fullName must contain letters' })
  fullName?: string
  @IsOptional() @IsString() @MaxLength(100) department?: string
  @IsOptional() @Trim() @IsEmail() @MaxLength(254) email?: string
  @IsOptional() @IsString() @MinLength(2) @MaxLength(150) program?: string
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(8) yearLevel?: number
  /**
   * Teacher-only governance overrides. Null clears the override and follows
   * the institution setting; omitted fields are left untouched.
   */
  @IsOptional() @IsBoolean() canResetStudentPasswords?: boolean | null
  @IsOptional() @IsBoolean() canEmergencyUnbindDevices?: boolean | null
  /**
   * Concurrent administrative designations (teacher targets only). Only
   * super admins may submit these; any other actor is rejected before the
   * update is applied.
   */
  @IsOptional() @IsBoolean() isItCoordinator?: boolean
  @IsOptional() @IsBoolean() isDepartmentHead?: boolean
  /** Sent by older apps. There is no registrar role any more, so it is accepted and ignored. */
  @IsOptional() @IsBoolean() isUserRegistrar?: boolean
  /**
   * Course scope of a course head (catalog codes; super admin only,
   * like the designation flags). `managesAllCourses` wins over the list.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  managedCourses?: string[]
  @IsOptional() @IsBoolean() managesAllCourses?: boolean
}

/** Only student <-> teacher transitions are assignable (Locked Decision 6). */
export class ChangeUserRoleDto {
  @IsIn(['teacher', 'student']) role!: AssignableUserRole
}

/**
 * Promote an existing teacher (`userId`) or create a fresh super admin
 * (`fullName` + `email` + `password`) — never both.
 */
export class CreateAdminDto {
  @IsOptional() @IsString() @MaxLength(128) userId?: string
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @Matches(PERSON_NAME, { message: 'fullName must contain letters' })
  fullName?: string
  @IsOptional() @Trim() @IsEmail() @MaxLength(254) email?: string
  @IsOptional() @IsStrongPassword() password?: string
  @IsOptional() @IsString() @MaxLength(100) department?: string
}
