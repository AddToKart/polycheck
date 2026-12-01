import { Module } from '@nestjs/common'
import { AiModule } from '../ai/ai.module'
import { AttendanceModule } from '../attendance/attendance.module'
import { InfrastructureModule } from '../infrastructure/infrastructure.module'
import { PrismaModule } from '../prisma/prisma.module'
import { SettingsModule } from '../settings/settings.module'
import { AttendanceImportController } from './attendance-import.controller'
import { AttendanceImportService } from './attendance-import.service'
import { FileReaderModule } from './readers/file-reader.module'
import { SheetReadingService } from './sheet-reading.service'

@Module({
  imports: [PrismaModule, InfrastructureModule, SettingsModule, AiModule, AttendanceModule, FileReaderModule],
  controllers: [AttendanceImportController],
  providers: [AttendanceImportService, SheetReadingService],
})
export class AttendanceImportModule {}
