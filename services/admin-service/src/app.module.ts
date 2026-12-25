import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { HttpErrorFilter, IDEMPOTENCY_STORE, IdempotencyInterceptor, prismaIdempotencyStore } from '@yc/contracts';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config, jwtPublicKey } from './config';
import { ClientsService } from './infra/clients.service';
import { MessagingModule } from './infra/messaging.module';
import { PrismaService } from './infra/prisma.service';
import { StorageService } from './infra/storage.provider';
import { AuditEventsConsumer } from './events/consumers/audit.consumer';
import { InternalController } from './internal/internal.controller';
import { AuditController } from './modules/audit/audit.controller';
import { AuditService } from './modules/audit/audit.service';
import { BackOfficeController } from './modules/back-office/back-office.controller';
import { DashboardService } from './modules/back-office/dashboard.service';
import { ExportsService } from './modules/back-office/exports.service';
import { SettingsService } from './modules/back-office/settings.service';
import { SnapshotScheduler } from './modules/back-office/snapshot.scheduler';
import { BackOfficeUsersService } from './modules/back-office/users.service';
import { AdminDisputesController } from './modules/dispute/admin-disputes.controller';
import { DisputeService } from './modules/dispute/dispute.service';
import { DisputesController } from './modules/dispute/disputes.controller';

@Module({
  imports: [
    ObservabilityModule.forRoot(),
    AuthKitModule.forRoot({
      serviceName: config.SERVICE_NAME,
      publicKey: jwtPublicKey(),
      issuer: config.JWT_ISSUER,
      internalSecret: config.INTERNAL_SERVICE_SECRET,
    }),
    MessagingModule,
  ],
  controllers: [BackOfficeController, AuditController, DisputesController, AdminDisputesController, InternalController],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: IDEMPOTENCY_STORE, useFactory: (p: PrismaService) => prismaIdempotencyStore(p.idempotencyKey), inject: [PrismaService] },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    ClientsService,
    StorageService,
    AuditService,
    DisputeService,
    DashboardService,
    ExportsService,
    SettingsService,
    BackOfficeUsersService,
    SnapshotScheduler,
    AuditEventsConsumer,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
