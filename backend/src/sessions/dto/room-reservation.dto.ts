import { IsBoolean } from 'class-validator'

export class RoomReservationDto {
  @IsBoolean() reserved!: boolean
}
