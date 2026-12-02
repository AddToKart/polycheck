import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Request } from '@nestjs/common'
import { IsString, MaxLength, MinLength } from 'class-validator'
import { Roles } from '../common/decorators/roles.decorator'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { RoomSwapsService } from './room-swaps.service'

class CreateRoomSwapDto {
  @IsString() @MinLength(1) @MaxLength(128) sessionId!: string
  @IsString() @MinLength(1) @MaxLength(128) targetSessionId!: string
}

/** Professors asking each other to exchange the rooms of two classes held at overlapping times. */
@Controller('room-swaps')
export class RoomSwapsController {
  constructor(private readonly swaps: RoomSwapsService) {}

  @Get()
  @Roles('teacher')
  list(@Request() req: AuthenticatedRequest) {
    return this.swaps.list(req.user)
  }

  @Get('candidates')
  @Roles('teacher')
  candidates(@Request() req: AuthenticatedRequest, @Query('sessionId') sessionId: string) {
    return this.swaps.candidates(req.user, sessionId ?? '')
  }

  @Post()
  @Roles('teacher')
  request(@Request() req: AuthenticatedRequest, @Body() dto: CreateRoomSwapDto) {
    return this.swaps.request(req.user, dto.sessionId, dto.targetSessionId)
  }

  @Post(':id/accept')
  @HttpCode(HttpStatus.OK)
  @Roles('teacher')
  accept(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.swaps.accept(req.user, id)
  }

  @Post(':id/decline')
  @HttpCode(HttpStatus.OK)
  @Roles('teacher')
  decline(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.swaps.decline(req.user, id)
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Roles('teacher')
  cancel(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.swaps.cancel(req.user, id)
  }
}
