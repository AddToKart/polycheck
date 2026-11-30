import { Module } from '@nestjs/common'
import { SettingsModule } from '../settings/settings.module'
import { ClassSchedulesController } from './class-schedules.controller'
import { ClassSchedulesService } from './class-schedules.service'

@Module({
  imports: [SettingsModule],
  controllers: [ClassSchedulesController],
  providers: [ClassSchedulesService],
})
export class ClassSchedulesModule {}
