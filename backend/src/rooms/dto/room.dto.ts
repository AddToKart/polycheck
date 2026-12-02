import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator'

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export class CreateRoomDto {
  @IsString() @MinLength(1) @MaxLength(40) code!: string
  @IsOptional() @IsString() @MaxLength(100) name?: string
  @IsOptional() @IsString() @MaxLength(100) building?: string
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) capacity?: number
}

export class UpdateRoomDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(40) code?: string
  @IsOptional() @IsString() @MaxLength(100) name?: string
  @IsOptional() @IsString() @MaxLength(100) building?: string
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) capacity?: number
  @IsOptional() @IsBoolean() isActive?: boolean
}

export class RoomAvailabilityQueryDto {
  @IsString() @Matches(ISO_DATE) date!: string
  @IsString() @Matches(TIME_OF_DAY) startTime!: string
  @IsString() @Matches(TIME_OF_DAY) endTime!: string
  /** Omit to check every active room. */
  @IsOptional() @IsString() roomId?: string
  /** The caller's own section never conflicts with itself. */
  @IsOptional() @IsString() excludeSectionId?: string
}

export class RoomAvailabilityWindowDto {
  @IsString() @Matches(ISO_DATE) date!: string
  @IsString() @Matches(TIME_OF_DAY) startTime!: string
  @IsString() @Matches(TIME_OF_DAY) endTime!: string
}

export class RoomAvailabilityBatchDto {
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => RoomAvailabilityWindowDto)
  windows!: RoomAvailabilityWindowDto[]
  @IsOptional() @IsString() roomId?: string
  @IsOptional() @IsString() excludeSectionId?: string
}
