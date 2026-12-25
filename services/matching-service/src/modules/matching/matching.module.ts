import { Inject, Injectable, Module, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import IORedis from 'ioredis';
import type Redis from 'ioredis';
import { Outbox } from '@yc/kafka-kit';
import { HealthRegistry } from '@yc/observability';
import { config } from '../../config';
import { HttpNotifyAdapter, HttpOrderAdapter, HttpRealtimeAdapter, HttpSupplyAdapter } from '../../infra/adapters/http.adapters';
import { OsrmTravelTimeAdapter, RedisAcceptLockAdapter, RedisFairnessAdapter, RedisGeoAdapter } from '../../infra/adapters/redis.adapters';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import {
  ACCEPT_LOCK_PORT,
  FAIRNESS_PORT,
  GEO_PORT,
  MATCHING_REPOSITORY,
  NOTIFY_PORT,
  ORDER_PORT,
  REALTIME_PORT,
  REDIS,
  SCHEDULER_PORT,
  SUPPLY_PORT,
  TRAVEL_TIME_PORT,
} from '../../infra/ports';
import { InternalController } from '../../internal/internal.controller';
import { MatchingConsumer } from '../../events/consumers/matching.consumer';
import { AdminMatchingController } from './admin-matching.controller';
import { AdminMatchingService } from './admin-matching.service';
import { MatchingEngine } from './engine';
import { BullScheduler, MatchingJobs } from './jobs';
import { OffersController } from './offers.controller';
import { PrismaMatchingRepository } from './prisma.repository';
import { SurgeService } from './surge.service';
import { MATCHING_ENGINE, SURGE_SERVICE } from './tokens';

@Injectable()
class MatchingLifecycle implements OnApplicationBootstrap, OnModuleDestroy {
  private jobs?: MatchingJobs;

  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(MATCHING_ENGINE) private readonly engine: MatchingEngine,
    @Inject(MATCHING_REPOSITORY) private readonly repo: PrismaMatchingRepository,
    @Inject(SURGE_SERVICE) private readonly surge: SurgeService,
    @Inject(SCHEDULER_PORT) private readonly scheduler: BullScheduler,
    private readonly health: HealthRegistry,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.health.register('redis', async () => {
      if (this.redis.status !== 'ready') throw new Error(`redis ${this.redis.status}`);
    });
    if (config.MATCHING_JOBS_ENABLED) {
      this.jobs = new MatchingJobs(this.engine, this.repo, this.surge);
      this.jobs.start().catch((err) => logger.error({ err: err?.message }, 'Could not start matching jobs'));
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.jobs?.stop();
    await this.scheduler.close().catch(() => undefined);
    this.redis.disconnect();
  }
}

@Module({
  controllers: [OffersController, AdminMatchingController, InternalController],
  providers: [
    {
      provide: REDIS,
      useFactory: () => {
        const r = new IORedis(config.REDIS_URL, { maxRetriesPerRequest: 2 });
        r.on('error', (err) => logger.warn({ err: err?.message }, 'Redis error'));
        return r;
      },
    },
    { provide: MATCHING_REPOSITORY, useFactory: (p: PrismaService, o: Outbox) => new PrismaMatchingRepository(p, o), inject: [PrismaService, Outbox] },
    { provide: GEO_PORT, useFactory: (r: Redis) => new RedisGeoAdapter(r), inject: [REDIS] },
    { provide: FAIRNESS_PORT, useFactory: (r: Redis) => new RedisFairnessAdapter(r), inject: [REDIS] },
    { provide: ACCEPT_LOCK_PORT, useFactory: (r: Redis) => new RedisAcceptLockAdapter(r), inject: [REDIS] },
    { provide: TRAVEL_TIME_PORT, useFactory: (r: Redis) => new OsrmTravelTimeAdapter(r, config.OSRM_BASE_URL), inject: [REDIS] },
    { provide: SUPPLY_PORT, useClass: HttpSupplyAdapter },
    { provide: ORDER_PORT, useClass: HttpOrderAdapter },
    { provide: REALTIME_PORT, useClass: HttpRealtimeAdapter },
    { provide: NOTIFY_PORT, useClass: HttpNotifyAdapter },
    { provide: SCHEDULER_PORT, useFactory: () => new BullScheduler() },
    { provide: SURGE_SERVICE, useFactory: (p: PrismaService, r: Redis, g: RedisGeoAdapter) => new SurgeService(p, r, g), inject: [PrismaService, REDIS, GEO_PORT] },
    {
      provide: MATCHING_ENGINE,
      useFactory: (repo, geo, supply, orders, realtime, notify, fairness, acceptLock, travelTime, scheduler, surge: SurgeService) =>
        new MatchingEngine({
          repo,
          geo,
          supply,
          orders,
          realtime,
          notify,
          fairness,
          acceptLock,
          travelTime,
          scheduler,
          emptyBatchRetryMs: config.MATCHING_EMPTY_BATCH_RETRY_SECONDS * 1000,
          logger,
          isSurge: (city) => surge.isSurge(city),
        }),
      inject: [MATCHING_REPOSITORY, GEO_PORT, SUPPLY_PORT, ORDER_PORT, REALTIME_PORT, NOTIFY_PORT, FAIRNESS_PORT, ACCEPT_LOCK_PORT, TRAVEL_TIME_PORT, SCHEDULER_PORT, SURGE_SERVICE],
    },
    AdminMatchingService,
    MatchingConsumer,
    MatchingLifecycle,
  ],
})
export class MatchingModule {}
