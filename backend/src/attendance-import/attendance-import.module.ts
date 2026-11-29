import { Module } from '@nestjs/common'
import { AiModule } from '../ai/ai.module'
import { AttendanceModule } from '../attendance/attendance.module'
import { InfrastructureModule } from '../infrastructure/infrastructure.module'
import { PrismaModule } from '../prisma/prisma.module'
import { SettingsModule } from '../settings/settings.module'
import { AttendanceImportController } from './attendance-import.controller'
import { AttendanceImportService } from './attendance-import.service'
import { FileReaderService } from './readers/file-reader.service'
import { SheetReadingService } from './sheet-reading.service'

@Module({
  imports: [PrismaModule, InfrastructureModule, SettingsModule, AiModule, AttendanceModule],
  controllers: [AttendanceImportController],
  providers: [AttendanceImportService, SheetReadingService, FileReaderService],
})
export class AttendanceImportModule {}
