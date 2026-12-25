import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';

/**
 * Removes expired auth artifacts (old cleanupExpiredAuthArtifacts, F-AUTH-17):
 * sessions expired or revoked more than 7 days ago, OTP codes older than 1 day,
 * login attempts older than 30 days. Runs hourly; safe on several replicas.
 */
@Injectable()
export class AuthCleanupService implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.run(), 60 * 60 * 1000);
    setTimeout(() => void this.run(), 30_000);
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<{ sessions: number; otps: number; attempts: number }> {
    try {
      const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
      const dayAgo = new Date(now.getTime() - 86_400_000);
      const monthAgo = new Date(now.getTime() - 30 * 86_400_000);
      const sessions = await this.prisma.session.deleteMany({
        where: { OR: [{ expiresAt: { lt: weekAgo } }, { revokedAt: { lt: weekAgo } }] },
      });
      const otps = await this.prisma.otpCode.deleteMany({ where: { createdAt: { lt: dayAgo } } });
      const attempts = await this.prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: monthAgo } } });
      const result = { sessions: sessions.count, otps: otps.count, attempts: attempts.count };
      if (result.sessions || result.otps || result.attempts) logger.info(result, 'Expired auth artifacts removed');
      return result;
    } catch (err: any) {
      logger.warn({ err: err?.message }, 'Auth cleanup failed');
      return { sessions: 0, otps: 0, attempts: 0 };
    }
  }
}
