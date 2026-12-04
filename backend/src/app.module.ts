import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core'
import { ScheduleModule } from '@nestjs/schedule'
import { LoggerModule } from 'nestjs-pino'
import { PrismaModule } from './prisma/prisma.module'
import { AuthModule } from './auth/auth.module'
import { UsersModule } from './users/users.module'
import { SubjectsModule } from './subjects/subjects.module'
import { SectionsModule } from './sections/sections.module'
import { ClassSchedulesModule } from './class-schedules/class-schedules.module'
import { SessionsModule } from './sessions/sessions.module'
import { RoomsModule } from './rooms/rooms.module'
import { AttendanceModule } from './attendance/attendance.module'
import { AttendanceImportModule } from './attendance-import/attendance-import.module'
import { MonitoringFormModule } from './monitoring-form/monitoring-form.module'
import { MeetingAttendanceModule } from './meeting-attendance/meeting-attendance.module'
import { DisputesModule } from './disputes/disputes.module'
import { SectionRolesModule } from './section-roles/section-roles.module'
import { SessionPermissionsModule } from './session-permissions/session-permissions.module'
import { ProofsModule } from './proofs/proofs.module'
import { DashboardModule } from './dashboard/dashboard.module'
import { SessionAuthGuard } from './common/guards/session-auth.guard'
import { PasswordChangeGuard } from './common/guards/password-change.guard'
import { MfaSetupGuard } from './common/guards/mfa-setup.guard'
import { MfaModule } from './mfa/mfa.module'
import { ItOperationsModule } from './it-operations/it-operations.module'
import { RolesGuard } from './common/guards/roles.guard'
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter'
import { HealthController } from './health.controller'
import { RealtimeModule } from './realtime/realtime.module'
import { InfrastructureModule } from './infrastructure/infrastructure.module'
import { SyncModule } from './sync/sync.module'
import { SettingsModule } from './settings/settings.module'
import { MaintenanceModule } from './common/services/maintenance.module'
import { MaintenanceModeModule } from './maintenance-mode/maintenance-mode.module'
import { MaintenanceGuard } from './maintenance-mode/maintenance.guard'
import { DesignationsGuard } from './common/guards/designations.guard'
import { validateEnv } from './common/config/env-validation'
import { IdempotencyInterceptor } from './common/interceptors/idempotency.interceptor'
import { AuditInterceptor } from './common/interceptors/audit.interceptor'
import { EventEmitterModule } from '@nestjs/event-emitter'
import { ObservabilityModule } from './observability/observability.module'
import { HttpMetricsInterceptor } from './observability/http-metrics.interceptor'
import { DistributedRateLimitGuard } from './common/guards/distributed-rate-limit.guard'
import { PrivacyConsentGuard } from './common/guards/privacy-consent.guard'
import { AuditLogsModule } from './audit-logs/audit-logs.module'
import { AiModule } from './ai/ai.module'
import { DocsModule } from './docs/docs.module'
import { StandingModule } from './standing/standing.module'
import { NotificationsModule } from './notifications/notifications.module'
import { ReportsModule } from './reports/reports.module'
import { AccountActivationModule } from './account-activation/account-activation.module'
import { MailModule } from './mail/mail.module'
import { PasswordResetModule } from './password-reset/password-reset.module'
import { ImportProfilesModule } from './import-profiles/import-profiles.module'

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: validateEnv,
    }),
    LoggerModule.forRoot({
      pinoHttp: {
        autoLogging: true,
        serializers: {
          req: (req) => ({
            id: req.id,
            method: req.method,
            url: req.url,
          }),
        },
      },
    }),
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    ObservabilityModule,
    PrismaModule,
    AuthModule,
    UsersModule,
    SubjectsModule,
    SectionsModule,
    ClassSchedulesModule,
    SessionsModule,
    RoomsModule,
    AttendanceModule,
    AttendanceImportModule,
    MonitoringFormModule,
    MeetingAttendanceModule,
    DisputesModule,
    SectionRolesModule,
    SessionPermissionsModule,
    ProofsModule,
    DashboardModule,
    RealtimeModule,
    InfrastructureModule,
    SyncModule,
    SettingsModule,
    AuditLogsModule,
    AiModule,
    DocsModule,
    StandingModule,
    NotificationsModule,
    ReportsModule,
    AccountActivationModule,
    PasswordResetModule,
    MfaModule,
    ItOperationsModule,
    MailModule,
    ImportProfilesModule,

    MaintenanceModule,
    MaintenanceModeModule,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: HttpMetricsInterceptor,
    },
    {
      provide: APP_GUARD,
      useClass: SessionAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PasswordChangeGuard,
    },
    {
      provide: APP_GUARD,
      useClass: MfaSetupGuard,
    },
    {
      provide: APP_GUARD,
      useClass: MaintenanceGuard,
    },
    {
      provide: APP_GUARD,
      useClass: DistributedRateLimitGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: DesignationsGuard,
    },
    {
      provide: APP_GUARD,
      useClass: PrivacyConsentGuard,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: IdempotencyInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditInterceptor,
    },
  ],
  controllers: [HealthController],
})
export class AppModule {}
