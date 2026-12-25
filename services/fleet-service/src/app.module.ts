import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { readPem } from '@yc/config';
import { HttpErrorFilter } from '@yc/contracts';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config } from './config';
import { MessagingModule } from './infra/messaging.module';
import { Upstreams } from './common/clients';
import { OrgContext } from './common/org-context';
import { FleetController, FleetInvitesController } from './modules/orgs/fleet.controller';
import { FleetService } from './modules/orgs/fleet.service';
import { KpiJob } from './modules/orgs/kpi.job';
import { AdminOrgsController } from './modules/admin/admin-orgs.controller';
import { InternalController } from './internal/internal.controller';
import { FleetConsumer } from './events/consumers/fleet.consumer';

@Module({
  imports: [
    ObservabilityModule.forRoot(),
    AuthKitModule.forRoot({
      serviceName: config.SERVICE_NAME,
      publicKey: readPem(config.JWT_PUBLIC_KEY, config.JWT_PUBLIC_KEY_FILE),
      issuer: config.JWT_ISSUER,
      internalSecret: config.INTERNAL_SERVICE_SECRET,
    }),
    MessagingModule,
  ],
  controllers: [FleetController, FleetInvitesController, AdminOrgsController, InternalController],
  providers: [{ provide: APP_FILTER, useClass: HttpErrorFilter }, Upstreams, OrgContext, FleetService, KpiJob, FleetConsumer],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
