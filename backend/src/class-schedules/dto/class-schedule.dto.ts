import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsObject,
} from 'class-validator'
import { CLASS_SCHEDULE_MAX_ROWS } from '@polycheck/shared'

// These only bound the size of what arrives. What is right or wrong in a row is decided by the
// schedule rules, which explain it beside the row instead of rejecting the whole file.

export class ScheduleMeetingDto {
  @IsString() @MaxLength(60) day!: string
  @IsString() @MaxLength(60) startTime!: string
  @IsString() @MaxLength(60) endTime!: string
  @IsOptional() @IsString() @MaxLength(200) room?: string
}

export class ScheduleRowDto {
  @IsInt() @Min(1) @Max(10_000) row!: number
  @IsString() @MaxLength(200) subjectCode!: string
  @IsString() @MaxLength(300) subjectTitle!: string
  @IsString() @MaxLength(200) courseSection!: string

  @IsArray()
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => ScheduleMeetingDto)
  meetings!: ScheduleMeetingDto[]
}

export class ScheduleTermDto {
  @IsString() @MaxLength(20) schoolYear!: string
  @IsString() @MaxLength(40) semester!: string
}

class ScheduleBaseDto {
  @IsString() @MaxLength(128) teacherId!: string

  @IsObject()
  @ValidateNested()
  @Type(() => ScheduleTermDto)
  term!: ScheduleTermDto
}

export class SchedulePreviewDto extends ScheduleBaseDto {
  @IsOptional() @IsString() @MaxLength(200) fileProfessorName?: string
  @IsOptional() @IsString() @MaxLength(254) fileProfessorEmail?: string

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CLASS_SCHEDULE_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => ScheduleRowDto)
  rows!: ScheduleRowDto[]
}

export class ScheduleSaveDto extends SchedulePreviewDto {
  @IsString() @MaxLength(64) checksum!: string
}

export class ScheduleClassDto extends ScheduleBaseDto {
  @IsObject()
  @ValidateNested()
  @Type(() => ScheduleRowDto)
  row!: ScheduleRowDto
}
