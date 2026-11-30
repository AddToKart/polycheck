import { IsIn, IsOptional, Matches } from 'class-validator'
import type { ReviewSort, ReviewState } from '@polycheck/shared'
import { SectionScopeQueryDto } from './section-scope-query.dto'

const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/

export class ReviewPageQueryDto extends SectionScopeQueryDto {
  @IsOptional() @IsIn(['pending', 'resolved']) state?: ReviewState
  @IsOptional() @Matches(CALENDAR_DATE) from?: string
  @IsOptional() @Matches(CALENDAR_DATE) to?: string
  @IsOptional() @IsIn(['newest', 'oldest', 'student']) sort?: ReviewSort
}
