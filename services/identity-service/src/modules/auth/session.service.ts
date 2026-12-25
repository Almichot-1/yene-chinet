import { createHash, randomBytes, randomUUID } from 'crypto';
import { Injectable } from '@nestjs/common';
import { signAccessToken } from '@yc/auth-kit';
import { ApiError, Role } from '@yc/contracts';
import { config, jwtPrivateKey } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';

export interface TokenPair {
  access: { token: string; expires: string };
  refresh: { token: string; expires: string };
}

export interface ClientInfo {
  ip?: string | null;
  userAgent?: string | null;
}

export const hashRefreshToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/**
 * Access token: JWT RS256, 15 min. Refresh token: opaque random 256-bit,
 * stored hashed, 30 days, rotated on each use; reuse of a rotated token
 * revokes the whole family (design 5.3 and 9.1).
 */
@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  private signAccess(account: { id: string; role: string; orgId: string | null }) {
    const privateKey = jwtPrivateKey();
    if (!privateKey) throw ApiError.unavailable('JWT private key is not configured', 'AUTH_NOT_CONFIGURED');
    return signAccessToken({
      userId: account.id,
      role: account.role as Role,
      orgId: account.orgId,
      privateKey,
      issuer: config.JWT_ISSUER,
      ttlSeconds: config.ACCESS_TOKEN_TTL_MINUTES * 60,
    });
  }

  async issue(
    account: { id: string; role: string; orgId: string | null },
    client: ClientInfo = {},
    familyId: string = randomUUID(),
  ): Promise<{ tokens: TokenPair; sessionId: string }> {
    const access = this.signAccess(account);
    const refreshToken = randomBytes(32).toString('base64url');
    const refreshExpires = new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    const session = await this.prisma.session.create({
      data: {
        accountId: account.id,
        familyId,
        refreshTokenHash: hashRefreshToken(refreshToken),
        accessJti: access.jti,
        expiresAt: refreshExpires,
        ip: client.ip ?? null,
        userAgent: client.userAgent?.slice(0, 300) ?? null,
      },
    });
    return {
      sessionId: session.id,
      tokens: {
        access: { token: access.token, expires: access.expiresAt.toISOString() },
        refresh: { token: refreshToken, expires: refreshExpires.toISOString() },
      },
    };
  }

  async rotate(refreshToken: string, client: ClientInfo = {}) {
    if (!refreshToken) throw ApiError.badRequest('Refresh token is required', undefined, 'REFRESH_TOKEN_REQUIRED');
    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: hashRefreshToken(refreshToken) },
      include: { account: true },
    });
    if (!session) throw ApiError.unauthorized('Invalid refresh token', 'INVALID_REFRESH_TOKEN');

    if (session.revokedAt) {
      if (session.replacedById) {
        // A rotated token was used again: treat as theft, revoke the family.
        await this.revokeFamily(session.familyId, 'REUSE_DETECTED');
        logger.warn({ accountId: session.accountId, familyId: session.familyId }, 'Refresh token reuse detected');
      }
      throw ApiError.unauthorized('Refresh token has been revoked', 'REFRESH_TOKEN_REVOKED');
    }
    if (session.expiresAt < new Date()) throw ApiError.unauthorized('Refresh token expired', 'REFRESH_TOKEN_EXPIRED');

    const account = session.account;
    if (account.deletedAt || account.status !== 'ACTIVE') {
      await this.revokeFamily(session.familyId, 'ACCOUNT_INACTIVE');
      throw ApiError.unauthorized('Account is no longer active', 'ACCOUNT_INACTIVE');
    }

    const issued = await this.issue(account, client, session.familyId);
    const claimed = await this.prisma.session.updateMany({
      where: { id: session.id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: 'ROTATED', replacedById: issued.sessionId, lastUsedAt: new Date() },
    });
    if (claimed.count === 0) {
      // Concurrent rotation of the same token: keep only one winner.
      await this.prisma.session.update({ where: { id: issued.sessionId }, data: { revokedAt: new Date(), revokedReason: 'RACE' } });
      throw ApiError.unauthorized('Refresh token has been revoked', 'REFRESH_TOKEN_REVOKED');
    }
    return { account, tokens: issued.tokens };
  }

  /** Logout: revoke by refresh token, or by the access token jti when no body is sent (old driver app). */
  async revoke(opts: { refreshToken?: string; accessJti?: string; accountId?: string }): Promise<void> {
    if (opts.refreshToken) {
      await this.prisma.session.updateMany({
        where: { refreshTokenHash: hashRefreshToken(opts.refreshToken), revokedAt: null },
        data: { revokedAt: new Date(), revokedReason: 'LOGOUT' },
      });
      return;
    }
    if (opts.accessJti) {
      await this.prisma.session.updateMany({
        where: { accessJti: opts.accessJti, revokedAt: null, ...(opts.accountId ? { accountId: opts.accountId } : {}) },
        data: { revokedAt: new Date(), revokedReason: 'LOGOUT' },
      });
    }
  }

  async revokeFamily(familyId: string, reason: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  }

  async revokeAllForAccount(accountId: string, reason: string): Promise<void> {
    await this.prisma.session.updateMany({ where: { accountId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
  }
}
