import { Module } from '@nestjs/common'
import { InfrastructureModule } from '../infrastructure/infrastructure.module'
import { NotificationsModule } from '../notifications/notifications.module'
import { ProofsModule } from '../proofs/proofs.module'
import { RealtimeModule } from '../realtime/realtime.module'
import { SettingsModule } from '../settings/settings.module'
import { ItAccountsService } from './it-accounts.service'
import { ItDiagnosticsService } from './it-diagnostics.service'
import { ItInsightsService } from './it-insights.service'
import { ItOperationsController } from './it-operations.controller'
import { SystemHealthService } from './system-health.service'

/** IT coordinator console: incident response, sessions, diagnostics, instances, alerts, maintenance schedule. */
@Module({
  imports: [InfrastructureModule, NotificationsModule, ProofsModule, RealtimeModule, SettingsModule],
  controllers: [ItOperationsController],
  providers: [ItAccountsService, ItDiagnosticsService, ItInsightsService, SystemHealthService],
  exports: [SystemHealthService],
})
export class ItOperationsModule {}
