import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { config } from '../config';
import { logger } from './messaging.module';

/** Shared Redis connection for the catalog cache (Redis is infrastructure, not a data owner). */
@Injectable()
export class RedisProvider implements OnModuleDestroy {
  readonly client: Redis | null;

  constructor() {
    if (!config.KAFKA_ENABLED && config.NODE_ENV === 'test') {
      this.client = null;
      return;
    }
    this.client = new Redis(config.REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1, enableOfflineQueue: false });
    this.client.on('error', (err) => logger.debug({ err: err.message }, 'Redis error'));
    this.client.connect().catch((err) => logger.warn({ err: err.message }, 'Redis not reachable (cache disabled until it is)'));
  }

  ready(): boolean {
    return !!this.client && this.client.status === 'ready';
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) await this.client.quit().catch(() => undefined);
  }
}
