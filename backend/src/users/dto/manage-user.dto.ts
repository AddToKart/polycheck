import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator'
import { Type } from 'class-transformer'
import { IsStrongPassword } from '../../common/decorators/strong-password.decorator'
import { Trim } from '../../common/dto/trim'

/** A person's name has at least one letter in it. */
const PERSON_NAME = /\p{L}/u

export class CreateTeacherDto {
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @Matches(PERSON_NAME, { message: 'fullName must contain letters' })
  fullName!: string
  @Trim() @IsEmail() @MaxLength(254) email!: string
  /** Omit to let the server generate a temporary password (returned once). */
  @IsOptional() @IsStrongPassword() password?: string
  @IsOptional() @IsString() @MaxLength(100) department?: string
}

export class CreateStudentDto {
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @Matches(PERSON_NAME, { message: 'fullName must contain letters' })
  fullName!: string
  @IsString()
  @Matches(/^\d{4}-\d{5}-[A-Z]{2}-\d$/, { message: 'studentId must use the format 2024-00001-MN-0' })
  studentId!: string
  @IsOptional() @Trim() @IsEmail() @MaxLength(254) email?: string
  /** Omit to let the server generate a temporary password (returned once). */
  @IsOptional() @IsStrongPassword() password?: string
  @IsString() @MinLength(2) @MaxLength(150) program!: string
  @Type(() => Number) @IsInt() @Min(1) @Max(8) yearLevel!: number
  /** Optional: the campus has no departments, so it defaults to the course code. */
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) department?: string
}

export class ResetPasswordDto {
  /** Omit to let the server generate a temporary password (returned once). */
  @IsOptional() @IsStrongPassword() password?: string
}

export class SetUserStatusDto {
  @IsBoolean() isActive!: boolean
}
