import { IsString, MinLength, IsOptional, MaxLength, Matches } from 'class-validator'

/** The same limits as creating a subject, so an edit cannot store what a new subject could not. */
export class UpdateSubjectDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  @IsOptional()
  name?: string

  @IsString()
  @MinLength(1)
  @MaxLength(30)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 ._-]*$/)
  @IsOptional()
  code?: string

  @IsString()
  @MaxLength(2000)
  @IsOptional()
  description?: string
}
