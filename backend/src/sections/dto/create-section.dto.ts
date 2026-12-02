import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  Matches,
  ValidateNested,
} from 'class-validator'
import { Trim } from '../../common/dto/trim'

class ScheduleDayDto {
  @IsString()
  @IsIn(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])
  day!: string

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTime!: string

  @IsString()
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  endTime!: string

  @IsString()
  @IsOptional()
  @MaxLength(100)
  room?: string

  @IsString()
  @IsOptional()
  @MaxLength(128)
  roomId?: string
}

export class CreateSectionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  subjectId!: string

  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  section!: string

  // Optional so legacy/Android clients keep validating; the web form requires
  // a course. Persisted trimmed, with an empty value normalized to null.
  @Trim()
  @IsString()
  @IsOptional()
  @MinLength(1)
  @MaxLength(30)
  course?: string

  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  room!: string

  @IsString()
  @IsOptional()
  @MaxLength(128)
  roomId?: string

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => ScheduleDayDto)
  schedule!: ScheduleDayDto[]

  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  semester!: string
}
