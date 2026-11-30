import { Type } from 'class-transformer'
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator'

/** The class filters and paging every filtered list accepts. They only narrow the viewer's scope. */
export class SectionScopeQueryDto {
  /** `current`, `all`, or a term key such as `2026-1`. */
  @IsOptional() @IsString() @MaxLength(80) term?: string
  @IsOptional() @IsString() @MaxLength(30) course?: string
  @IsOptional() @IsString() @MaxLength(128) subjectId?: string
  @IsOptional() @IsString() @MaxLength(128) sectionId?: string
  @IsOptional() @IsString() @MaxLength(128) professorId?: string
  @IsOptional() @IsString() @MaxLength(100) q?: string
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100_000) page?: number
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number
}
