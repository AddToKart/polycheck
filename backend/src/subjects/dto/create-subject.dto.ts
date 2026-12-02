import { IsString, MinLength, IsOptional, MaxLength, Matches } from 'class-validator'
import { Trim } from '../../common/dto/trim'

export class CreateSubjectDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string

  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/)
  code!: string

  @Trim()
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  description?: string
}
