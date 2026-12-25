import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { AuthKitModule } from '@yc/auth-kit';
import { HttpErrorFilter, IDEMPOTENCY_STORE, IdempotencyInterceptor, prismaIdempotencyStore } from '@yc/contracts';
import { CorrelationMiddleware, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config, jwtPublicKey } from './config';
import { IdentityClient, OrderClient, RealtimeClient } from './common/clients';
import { RedisService } from './common/redis.service';
import { StorageService } from './common/storage.service';
import { OrderEventsConsumer } from './events/consumers/order-events.consumer';
import { MessagingModule } from './infra/messaging.module';
import { PrismaService } from './infra/prisma.service';
import { InternalController } from './internal/internal.controller';
import { AdminReviewController, ReviewController } from './modules/review/review.controller';
import { ReviewService } from './modules/review/review.service';
import { TrackingService } from './modules/tracking/tracking.service';
import { AdminTripController } from './modules/trip/admin-trip.controller';
import { FleetTripController } from './modules/trip/fleet-trip.controller';
import { TimersService } from './modules/trip/timers.service';
import { TripController } from './modules/trip/trip.controller';
import { TripService } from './modules/trip/trip.service';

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
  controllers: [TripController, AdminTripController, FleetTripController, ReviewController, AdminReviewController, InternalController],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: IDEMPOTENCY_STORE, useFactory: (p: PrismaService) => prismaIdempotencyStore(p.idempotencyKey), inject: [PrismaService] },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    OrderClient,
    IdentityClient,
    RealtimeClient,
    RedisService,
    StorageService,
    TimersService,
    TripService,
    TrackingService,
    ReviewService,
    OrderEventsConsumer,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
