import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request } from '@nestjs/common'
import { RoomsService } from './rooms.service'
import { Roles } from '../common/decorators/roles.decorator'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { CreateRoomDto, RoomAvailabilityBatchDto, RoomAvailabilityQueryDto, UpdateRoomDto } from './dto/room.dto'

@Controller('rooms')
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Get()
  @Roles('teacher', 'super_admin')
  list(@Request() req: AuthenticatedRequest, @Query('includeInactive') includeInactive?: string) {
    return this.rooms.list(req.user, includeInactive === '1' || includeInactive === 'true')
  }

  @Get('status')
  @Roles('teacher', 'super_admin')
  statuses(@Request() req: AuthenticatedRequest) {
    return this.rooms.statuses(req.user)
  }

  @Get(':id/schedule')
  @Roles('teacher', 'super_admin')
  schedule(@Param('id') id: string, @Query('date') date: string) {
    return this.rooms.schedule(id, date ?? '')
  }

  @Get('availability')
  @Roles('teacher', 'super_admin')
  availability(@Request() req: AuthenticatedRequest, @Query() query: RoomAvailabilityQueryDto) {
    return this.rooms.availability(req.user, query)
  }

  @Post('availability')
  @Roles('teacher', 'super_admin')
  @HttpCode(HttpStatus.OK)
  availabilityBatch(@Request() req: AuthenticatedRequest, @Body() dto: RoomAvailabilityBatchDto) {
    return this.rooms.availabilityBatch(req.user, dto)
  }

  @Post()
  @Roles('super_admin')
  create(@Request() req: AuthenticatedRequest, @Body() dto: CreateRoomDto) {
    return this.rooms.create(dto, req.user)
  }

  @Patch(':id')
  @Roles('super_admin')
  update(@Request() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: UpdateRoomDto) {
    return this.rooms.update(id, dto, req.user)
  }

  @Delete(':id')
  @Roles('super_admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.rooms.remove(id, req.user)
  }
}
