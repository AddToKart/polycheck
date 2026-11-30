import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Query, Request } from '@nestjs/common'
import { ReadOnlyRequest } from '../common/decorators/read-only-request.decorator'
import { Roles } from '../common/decorators/roles.decorator'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { ClassSchedulesService } from './class-schedules.service'
import { ScheduleClassDto, SchedulePreviewDto, ScheduleSaveDto } from './dto/class-schedule.dto'

@Controller('class-schedules')
export class ClassSchedulesController {
  constructor(private readonly schedules: ClassSchedulesService) {}

  /** Everyone signed in may ask, so each app knows whether professors can edit schedules. */
  @Get('mode')
  mode() {
    return this.schedules.mode()
  }

  @Get('professors')
  @Roles('super_admin')
  professors(@Request() req: AuthenticatedRequest, @Query('term') term?: string) {
    return this.schedules.professors(req.user, term)
  }

  @Get('professors/:teacherId')
  @Roles('super_admin')
  professorSchedule(
    @Request() req: AuthenticatedRequest,
    @Param('teacherId') teacherId: string,
    @Query('term') term?: string,
  ) {
    return this.schedules.professorSchedule(req.user, teacherId, term)
  }

  @Post('preview')
  @ReadOnlyRequest()
  @HttpCode(HttpStatus.OK)
  @Roles('super_admin')
  preview(@Request() req: AuthenticatedRequest, @Body() dto: SchedulePreviewDto) {
    return this.schedules.preview(req.user, dto)
  }

  @Post()
  @Roles('super_admin')
  save(@Request() req: AuthenticatedRequest, @Body() dto: ScheduleSaveDto) {
    return this.schedules.save(req.user, dto)
  }

  @Post('classes')
  @Roles('super_admin')
  addClass(@Request() req: AuthenticatedRequest, @Body() dto: ScheduleClassDto) {
    return this.schedules.addClass(req.user, dto)
  }

  @Patch('classes/:sectionId')
  @Roles('super_admin')
  editClass(
    @Request() req: AuthenticatedRequest,
    @Param('sectionId') sectionId: string,
    @Body() dto: ScheduleClassDto,
  ) {
    return this.schedules.editClass(req.user, sectionId, dto)
  }

  @Delete('classes/:sectionId')
  @Roles('super_admin')
  removeClass(@Request() req: AuthenticatedRequest, @Param('sectionId') sectionId: string) {
    return this.schedules.removeClass(req.user, sectionId)
  }
}
