import { Inject, Injectable, MiddlewareConsumer, Module, NestModule, OnApplicationBootstrap } from '@nestjs/common';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import Redis from 'ioredis';
import { AuthKitModule } from '@yc/auth-kit';
import { HttpErrorFilter, IDEMPOTENCY_STORE, IdempotencyInterceptor, prismaIdempotencyStore } from '@yc/contracts';
import { CorrelationMiddleware, HealthRegistry, MetricsMiddleware, ObservabilityModule } from '@yc/observability';
import { config, jwtPublicKey } from './config';
import { MessagingModule, logger } from './infra/messaging.module';
import { PrismaService } from './infra/prisma.service';
import { ServiceClients } from './common/clients';
import { PRESENCE_STORE, PresenceStore, REDIS, RedisPresenceStore } from './common/presence.store';
import { S3KycStorage, STORAGE } from './common/storage';
import { DriverController } from './modules/driver/driver.controller';
import { DriverAdminController } from './modules/driver/driver-admin.controller';
import { DriverService } from './modules/driver/driver.service';
import { DocumentsService } from './modules/driver/documents.service';
import { EligibilityService } from './modules/driver/eligibility.service';
import { PresenceService } from './modules/driver/presence.service';
import { AgentAdminController, AgentController } from './modules/agent/agent.controller';
import { AgentService } from './modules/agent/agent.service';
import { KycAdminController, KycController } from './modules/kyc/kyc.controller';
import { KycService } from './modules/kyc/kyc.service';
import { INSURANCE_QUEUE, InsuranceQueue } from './modules/kyc/insurance.queue';
import { InternalController } from './internal/internal.controller';
import { SupplyConsumer, SupplyEventHandlers } from './events/consumers/supply.consumer';

@Injectable()
class SupplyHealth implements OnApplicationBootstrap {
  constructor(
    private readonly health: HealthRegistry,
    @Inject(PRESENCE_STORE) private readonly presence: PresenceStore,
    @Inject(STORAGE) private readonly storage: S3KycStorage,
  ) {}
  async onApplicationBootstrap(): Promise<void> {
    this.health.register('redis', () => this.presence.ping());
    if (config.STORAGE_ENABLED) {
      await this.storage.kit.ensureBucket().catch((err) => logger.warn({ err: err?.message }, 'Could not ensure KYC bucket'));
    }
  }
}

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
  controllers: [DriverController, DriverAdminController, AgentController, AgentAdminController, KycController, KycAdminController, InternalController],
  providers: [
    { provide: APP_FILTER, useClass: HttpErrorFilter },
    { provide: IDEMPOTENCY_STORE, useFactory: (p: PrismaService) => prismaIdempotencyStore(p.idempotencyKey), inject: [PrismaService] },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
    {
      provide: REDIS,
      useFactory: () => {
        const r = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 2, enableOfflineQueue: true });
        r.on('error', (err) => logger.warn({ err: err.message }, 'Redis error'));
        return r;
      },
    },
    { provide: PRESENCE_STORE, useFactory: (r: Redis) => new RedisPresenceStore(r), inject: [REDIS] },
    { provide: STORAGE, useFactory: () => new S3KycStorage() },
    { provide: INSURANCE_QUEUE, useExisting: InsuranceQueue },
    InsuranceQueue,
    ServiceClients,
    DriverService,
    DocumentsService,
    EligibilityService,
    PresenceService,
    AgentService,
    KycService,
    SupplyEventHandlers,
    SupplyConsumer,
    SupplyHealth,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(CorrelationMiddleware, MetricsMiddleware).forRoutes('*');
  }
}
