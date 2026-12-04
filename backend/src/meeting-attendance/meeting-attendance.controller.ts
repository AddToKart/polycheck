import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  Request,
  Res,
} from '@nestjs/common'
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator'
import type { Response } from 'express'
import type { MeetingProvider } from '@polycheck/shared'
import { Public } from '../common/decorators/public.decorator'
import { Roles } from '../common/decorators/roles.decorator'
import { Trim } from '../common/dto/trim'
import type { AuthenticatedRequest } from '../common/types/authenticated-request'
import { MAX_MEETING_FILE_CHARS, MeetingAttendanceService } from './meeting-attendance.service'

class MeetingUploadDto {
  @Trim() @IsString() @MinLength(1) @MaxLength(200) fileName!: string
  @IsString() @MinLength(1) @MaxLength(MAX_MEETING_FILE_CHARS) content!: string
}

class MeetingConnectDto {
  @IsOptional() @IsString() @MaxLength(300) returnTo?: string
}

/** URL names of the two platforms (`/connections/google`, `/oauth/microsoft/callback`). */
const PROVIDER_PATHS: Record<string, MeetingProvider> = {
  google: 'google_meet',
  google_meet: 'google_meet',
  microsoft: 'microsoft_teams',
  microsoft_teams: 'microsoft_teams',
}

function providerOf(value: string): MeetingProvider {
  const provider = PROVIDER_PATHS[value]
  if (!provider) throw new NotFoundException('Unknown meeting platform')
  return provider
}

/**
 * Google Meet and Microsoft Teams attendance beside an online class: uploaded files and connected accounts. A
 * report only; nothing here changes an attendance mark.
 */
@Controller('meeting-attendance')
@Roles('teacher', 'super_admin')
export class MeetingAttendanceController {
  constructor(private readonly meetings: MeetingAttendanceService) {}

  @Get('sessions/:sessionId')
  list(@Request() req: AuthenticatedRequest, @Param('sessionId') sessionId: string) {
    return this.meetings.list(req.user, sessionId)
  }

  @Post('sessions/:sessionId/upload')
  @Roles('teacher')
  upload(@Request() req: AuthenticatedRequest, @Param('sessionId') sessionId: string, @Body() dto: MeetingUploadDto) {
    return this.meetings.upload(req.user, sessionId, dto)
  }

  @Post('sessions/:sessionId/fetch')
  @HttpCode(200)
  @Roles('teacher')
  fetch(@Request() req: AuthenticatedRequest, @Param('sessionId') sessionId: string) {
    return this.meetings.fetchConnected(req.user, sessionId)
  }

  @Delete('reports/:id')
  @Roles('teacher')
  remove(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.meetings.remove(req.user, id)
  }

  @Get('connections')
  @Roles('teacher')
  connections(@Request() req: AuthenticatedRequest) {
    return this.meetings.connections(req.user)
  }

  @Post('connections/:provider')
  @HttpCode(200)
  @Roles('teacher')
  connect(@Request() req: AuthenticatedRequest, @Param('provider') provider: string, @Body() dto: MeetingConnectDto) {
    return this.meetings.connect(req.user, providerOf(provider), dto.returnTo)
  }

  @Delete('connections/:provider')
  @Roles('teacher')
  disconnect(@Request() req: AuthenticatedRequest, @Param('provider') provider: string) {
    return this.meetings.disconnect(req.user, providerOf(provider))
  }

  /** Google or Microsoft sends the browser here after sign-in; the one-time state ties it to the professor. */
  @Public()
  // No signed-in user here: the class-wide role rule would refuse the browser.
  @Roles()
  @Get('oauth/:provider/callback')
  async callback(
    @Param('provider') provider: string,
    @Query() query: { code?: string; state?: string; error?: string },
    @Res() res: Response,
  ) {
    res.redirect(302, await this.meetings.callback(providerOf(provider), query))
  }
}
