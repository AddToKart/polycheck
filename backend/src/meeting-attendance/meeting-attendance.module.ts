import { Module } from '@nestjs/common'
import { InfrastructureModule } from '../infrastructure/infrastructure.module'
import { PrismaModule } from '../prisma/prisma.module'
import { MeetingAttendanceController } from './meeting-attendance.controller'
import { MeetingAttendanceService } from './meeting-attendance.service'

/** Google Meet and Microsoft Teams attendance reports for online classes. */
@Module({
  imports: [PrismaModule, InfrastructureModule],
  controllers: [MeetingAttendanceController],
  providers: [MeetingAttendanceService],
})
export class MeetingAttendanceModule {}
