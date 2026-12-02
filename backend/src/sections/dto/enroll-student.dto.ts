import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator'
import { Trim } from '../../common/dto/trim'

export class EnrollStudentDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  studentId!: string

  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  studentName!: string

  /** The professor confirmed adding a student of another program. */
  @IsOptional()
  @IsBoolean()
  allowDifferentProgram?: boolean
}
