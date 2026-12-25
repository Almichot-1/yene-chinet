import type Redis from 'ioredis';

/**
 * Fixed-window counter in Redis per (bucket, user or IP). Falls back to an
 * in-memory map when Redis is down so the gateway keeps serving (fail soft).
 */
export class RateLimiter {
  private readonly memory = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly redis: Redis | null,
    private readonly windowSeconds: number,
  ) {}

  async hit(key: string, limit: number): Promise<{ allowed: boolean; remaining: number; resetSeconds: number }> {
    const windowId = Math.floor(Date.now() / 1000 / this.windowSeconds);
    const redisKey = `rl:${key}:${windowId}`;
    let count: number;
    if (this.redis && this.redis.status === 'ready') {
      try {
        count = await this.redis.incr(redisKey);
        if (count === 1) await this.redis.expire(redisKey, this.windowSeconds + 1);
      } catch {
        count = this.memoryHit(redisKey);
      }
    } else {
      count = this.memoryHit(redisKey);
    }
    const resetSeconds = this.windowSeconds - (Math.floor(Date.now() / 1000) % this.windowSeconds);
    return { allowed: count <= limit, remaining: Math.max(0, limit - count), resetSeconds };
  }

  private memoryHit(key: string): number {
    const now = Date.now();
    const entry = this.memory.get(key);
    if (!entry || entry.resetAt < now) {
      this.memory.set(key, { count: 1, resetAt: now + this.windowSeconds * 1000 });
      if (this.memory.size > 50_000) this.memory.clear();
      return 1;
    }
    entry.count += 1;
    return entry.count;
  }
}
