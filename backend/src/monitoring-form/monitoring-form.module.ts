import { Module } from '@nestjs/common'
import { PrismaModule } from '../prisma/prisma.module'
import { ProofsModule } from '../proofs/proofs.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { MonitoringFormController } from './monitoring-form.controller'
import { MonitoringFormService } from './monitoring-form.service'

@Module({
  imports: [PrismaModule, ProofsModule, NotificationsModule],
  controllers: [MonitoringFormController],
  providers: [MonitoringFormService],
})
export class MonitoringFormModule {}
