import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { readPem } from '@yc/config';
import { HttpErrorFilter } from '@yc/contracts';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config } from './config';
import { MessagingModule } from './infra/messaging.module';
import { storageProvider } from './common/storage';
import { IdentityClient } from './common/identity.client';
import { CustomersController } from './modules/customers/customers.controller';
import { CustomersService } from './modules/customers/customers.service';
import { AdminCustomersController } from './modules/admin/admin-customers.controller';
import { InternalController } from './internal/internal.controller';
import { IdentityConsumer } from './events/consumers/identity.consumer';
import { StorageBootstrap } from './health/storage.health';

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
  controllers: [CustomersController, AdminCustomersController, InternalController],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    storageProvider,
    IdentityClient,
    CustomersService,
    IdentityConsumer,
    StorageBootstrap,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
