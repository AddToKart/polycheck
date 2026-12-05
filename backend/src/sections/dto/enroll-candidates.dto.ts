import { IsString, MaxLength, MinLength } from 'class-validator'
import { Trim } from '../../common/dto/trim'

export class EnrollCandidatesQueryDto {
  /** Part of a student's name, student number or school email. */
  @Trim()
  @IsString()
  @MinLength(2, { message: 'Type at least 2 characters to search.' })
  @MaxLength(80)
  q!: string
}
