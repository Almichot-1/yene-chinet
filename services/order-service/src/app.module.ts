import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { HttpErrorFilter, IDEMPOTENCY_STORE, IdempotencyInterceptor, prismaIdempotencyStore } from '@yc/contracts';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config, jwtPublicKey } from './config';
import { ServiceClients } from './infra/clients';
import { MessagingModule } from './infra/messaging.module';
import { PrismaService } from './infra/prisma.service';
import { RedisProvider } from './infra/redis.provider';
import { StorageProvider } from './infra/storage.provider';
import { OrderEventsConsumer } from './events/consumers/order.consumer';
import { InternalOrdersController } from './internal/internal.controller';
import { CatalogService } from './modules/pricing/catalog.service';
import { DistanceService } from './modules/pricing/distance.service';
import { PricingAdminController } from './modules/pricing/pricing-admin.controller';
import { PricingAdminService } from './modules/pricing/pricing-admin.service';
import { PricingController } from './modules/pricing/pricing.controller';
import { PricingSeed } from './modules/pricing/pricing.seed';
import { QuoteService } from './modules/pricing/quote.service';
import { AdminOrdersController } from './modules/order/admin-orders.controller';
import { ContractService } from './modules/order/contract.service';
import { FleetOrdersController } from './modules/order/fleet-orders.controller';
import { OrderSagaService } from './modules/order/order-saga.service';
import { OrderTimers } from './modules/order/order-timers.service';
import { OrderTransitions } from './modules/order/order-transitions';
import { OrderController } from './modules/order/order.controller';
import { OrderService } from './modules/order/order.service';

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
  controllers: [
    // order module ("active-count" and "photos/upload-url" are declared before ":id")
    OrderController,
    AdminOrdersController,
    FleetOrdersController,
    // pricing module
    PricingController,
    PricingAdminController,
    InternalOrdersController,
  ],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: IDEMPOTENCY_STORE, useFactory: (p: PrismaService) => prismaIdempotencyStore(p.idempotencyKey), inject: [PrismaService] },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    RedisProvider,
    StorageProvider,
    ServiceClients,
    // pricing
    CatalogService,
    DistanceService,
    QuoteService,
    PricingAdminService,
    PricingSeed,
    // order
    OrderTransitions,
    OrderTimers,
    ContractService,
    OrderService,
    OrderSagaService,
    OrderEventsConsumer,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
