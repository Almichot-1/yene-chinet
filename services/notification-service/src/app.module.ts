import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { readPem } from '@yc/config';
import { HttpErrorFilter } from '@yc/contracts';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config } from './config';
import { MessagingModule } from './infra/messaging.module';
import { Upstreams } from './common/clients';
import { TemplatesService } from './modules/templates/templates.service';
import { DeliveryProcessor } from './modules/delivery/delivery.processor';
import { DeliveryQueue } from './modules/delivery/delivery.queue';
import { EMAIL_SENDER, FcmSender, MySmsEthiopiaSender, PUSH_SENDER, SMS_SENDER, SmtpSender } from './modules/delivery/providers';
import { NotificationsService } from './modules/notifications/notifications.service';
import { NotificationsController } from './modules/notifications/notifications.controller';
import { AdminNotificationsController } from './modules/admin/admin-notifications.controller';
import { InternalController } from './internal/internal.controller';
import { EventsConsumer } from './events/consumers/events.consumer';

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
  controllers: [NotificationsController, AdminNotificationsController, InternalController],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: SMS_SENDER, useClass: MySmsEthiopiaSender },
    { provide: PUSH_SENDER, useClass: FcmSender },
    { provide: EMAIL_SENDER, useClass: SmtpSender },
    Upstreams,
    TemplatesService,
    DeliveryProcessor,
    DeliveryQueue,
    NotificationsService,
    EventsConsumer,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
