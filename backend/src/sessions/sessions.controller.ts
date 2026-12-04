import { Body, Controller, Get, Param, Patch, Post, Query, Request } from '@nestjs/common'
import { RescheduleSessionDto } from './dto/reschedule-session.dto'
import { CancelSessionDto } from './dto/cancel-session.dto'
import { Roles } from '../common/decorators/roles.decorator'
import { CreateSessionDto, ActivateSessionDto, CreateBulkSessionsDto } from './dto/create-session.dto'
import { SessionsService } from './sessions.service'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { BlocksArchivedSubject } from '../common/guards/archived-subject.guard'
import { parsePagination } from '../common/utils/pagination'

@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  /** `term` (a term key, as in `/sections/terms`) narrows to that term's classes; without it, every class. */
  @Get()
  findAll(@Request() req: AuthenticatedRequest, @Query('sectionId') sectionId?: string, @Query('term') term?: string) {
    return this.sessions.findAll(req.user, sectionId, term?.slice(0, 40))
  }

  @Get('page')
  findPage(
    @Request() req: AuthenticatedRequest,
    @Query('sectionId') sectionId?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.sessions.findPage(req.user, sectionId, parsePagination(limit, offset))
  }

  @Get(':id')
  findOne(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sessions.findOne(id, req.user)
  }

  @Post()
  @BlocksArchivedSubject('section', 'body.sectionId')
  @Roles('teacher', 'student')
  create(@Request() req: AuthenticatedRequest, @Body() dto: CreateSessionDto) {
    return this.sessions.create(dto, req.user)
  }

  @Patch(':id')
  @Roles('teacher')
  @BlocksArchivedSubject('session', 'params.id')
  reschedule(@Request() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: RescheduleSessionDto) {
    return this.sessions.reschedule(id, dto, req.user)
  }

  /** Cancels a class that has not started. The reason is required and the cancellation is audited. */
  @Post(':id/cancel')
  @Roles('teacher')
  @BlocksArchivedSubject('session', 'params.id')
  cancel(@Request() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: CancelSessionDto) {
    return this.sessions.cancel(id, dto, req.user)
  }

  @Post('bulk')
  @BlocksArchivedSubject('section', 'body.sectionId')
  @Roles('teacher')
  createBulk(@Request() req: AuthenticatedRequest, @Body() dto: CreateBulkSessionsDto) {
    return this.sessions.createBulk(dto, req.user)
  }

  @Post(':id/activate')
  @BlocksArchivedSubject('session', 'params.id')
  @Roles('teacher')
  activate(@Request() req: AuthenticatedRequest, @Param('id') id: string, @Body() dto: ActivateSessionDto) {
    return this.sessions.activate(id, dto, req.user)
  }

  @Post(':id/end')
  @Roles('teacher')
  end(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.sessions.end(id, req.user)
  }
}
