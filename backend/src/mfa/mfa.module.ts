import { Module } from '@nestjs/common'
import { InfrastructureModule } from '../infrastructure/infrastructure.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { MfaController } from './mfa.controller'
import { MfaService } from './mfa.service'

/** Two-step sign-in for staff (authenticator app, backup codes, emailed code). */
@Module({
  imports: [InfrastructureModule, NotificationsModule],
  controllers: [MfaController],
  providers: [MfaService],
  exports: [MfaService],
})
export class MfaModule {}
