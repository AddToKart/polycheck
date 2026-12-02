import { Transform } from 'class-transformer'
import { IsString, MaxLength, MinLength } from 'class-validator'

/** Why a class that has not started is being cancelled. Saved in the audit log, so it must say something. */
export class CancelSessionDto {
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(5, { message: 'Say why the class is cancelled (at least 5 characters)' })
  @MaxLength(300)
  reason!: string
}
