import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator'
import { Trim } from '../../common/dto/trim'

// Same validation as CreateSectionDto: a schedule entry always replaces a
// persisted row, so `day` must be a real weekday and times must be HH:mm.
// Otherwise `{ day: 'Funday' }` reaches Prisma as a 500 and `9:00` corrupts
// sessionDurationMinutes (online auto-end would shrink to 15 minutes).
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

// The same limits as CreateSectionDto: an update must not accept what a create would refuse.
export class UpdateSectionDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @IsOptional()
  section?: string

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
  @IsOptional()
  room?: string

  @IsString()
  @IsOptional()
  @MaxLength(128)
  roomId?: string

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => ScheduleDayDto)
  @IsOptional()
  schedule?: ScheduleDayDto[]

  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @IsOptional()
  semester?: string
}
