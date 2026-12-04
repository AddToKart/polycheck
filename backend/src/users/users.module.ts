import { Module } from '@nestjs/common'
import { NotificationsModule } from '../notifications/notifications.module'
import { SettingsModule } from '../settings/settings.module'
import { AccountActivationModule } from '../account-activation/account-activation.module'
import { MailModule } from '../mail/mail.module'
import { FileReaderModule } from '../attendance-import/readers/file-reader.module'
import { InfrastructureModule } from '../infrastructure/infrastructure.module'
import { MfaModule } from '../mfa/mfa.module'
import { StudentImportFilesController } from './student-import-files.controller'
import { UsersController } from './users.controller'
import { UsersService } from './users.service'
import { StudentImportService } from './student-import.service'
import { StudentImportQueueService } from './student-import-queue.service'
import { DeviceBindingService } from './device-binding.service'

@Module({
  imports: [
    NotificationsModule,
    SettingsModule,
    AccountActivationModule,
    MailModule,
    InfrastructureModule,
    FileReaderModule,
    MfaModule,
  ],
  controllers: [UsersController, StudentImportFilesController],
  providers: [UsersService, StudentImportService, StudentImportQueueService, DeviceBindingService],
  exports: [UsersService, DeviceBindingService],
})
export class UsersModule {}
