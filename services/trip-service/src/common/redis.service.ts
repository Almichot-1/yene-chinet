import { Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { config } from '../config';

/** Shared Redis (design 7.1: cache/geo/locks, never the data owner). Optional in unit tests. */
@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis | null;

  constructor() {
    if (config.NODE_ENV === 'test' || !config.QUEUES_ENABLED) {
      this.client = null;
    } else {
      this.client = new Redis(config.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false });
      this.client.on('error', () => undefined);
    }
  }

  get ready(): boolean {
    return !!this.client && this.client.status === 'ready';
  }

  async get(key: string): Promise<string | null> {
    if (!this.ready) return null;
    try {
      return await this.client!.get(key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (!this.ready) return;
    try {
      if (ttlSeconds) await this.client!.set(key, value, 'EX', ttlSeconds);
      else await this.client!.set(key, value);
    } catch {
      /* cache only */
    }
  }

  /** SET NX EX — returns true when the caller got the slot. Falls back to true without Redis. */
  async claim(key: string, ttlSeconds: number): Promise<boolean> {
    if (!this.ready) return true;
    try {
      return (await this.client!.set(key, '1', 'EX', ttlSeconds, 'NX')) === 'OK';
    } catch {
      return true;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) this.client.disconnect();
  }
}
