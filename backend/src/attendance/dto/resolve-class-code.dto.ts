import { IsString, MaxLength } from 'class-validator'
import { Trim } from '../../common/dto/trim'

export class ResolveClassCodeDto {
  @Trim()
  @IsString()
  @MaxLength(20)
  code!: string
}
