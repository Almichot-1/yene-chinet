import { Injectable } from '@nestjs/common';
import { AuthUser } from '@yc/auth-kit';
import { ApiError } from '@yc/contracts';
import { PrismaService } from '../infra/prisma.service';
import { Upstreams } from './clients';

/**
 * Org scoping (design 5.6, 9.1 "Org scope"): every fleet query filters by the
 * orgId from the token. When the token predates the org (orgId missing) we fall
 * back to the caller's membership. A token orgId is honoured only if the caller
 * is still a member of that org, so a stale or forged claim cannot cross orgs.
 */
@Injectable()
export class OrgContext {
  constructor(
    private readonly prisma: PrismaService,
    private readonly upstreams: Upstreams,
  ) {}

  /** Resolves the caller's org id or throws 404 ORG_NOT_FOUND. */
  async resolve(user: AuthUser): Promise<string> {
    if (user.orgId) {
      const member = await this.prisma.orgMember.findUnique({ where: { orgId_userId: { orgId: user.orgId, userId: user.id } } });
      if (member) return user.orgId;
    }
    const membership = await this.prisma.orgMember.findFirst({ where: { userId: user.id }, orderBy: { createdAt: 'asc' } });
    if (!membership) throw ApiError.notFound('You do not belong to a fleet organization yet', 'ORG_NOT_FOUND');
    return membership.orgId;
  }

  /** For GET/PATCH /fleet/orgs/me: a FLEET_OWNER without an org gets one created on demand. */
  async resolveOrCreate(user: AuthUser): Promise<string> {
    try {
      return await this.resolve(user);
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== 'ORG_NOT_FOUND') throw err;
    }
    const account = await this.upstreams.getAccount(user.id);
    const org = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.organization.findFirst({ where: { ownerUserId: user.id } });
      if (existing) {
        await tx.orgMember.upsert({
          where: { orgId_userId: { orgId: existing.id, userId: user.id } },
          create: { orgId: existing.id, userId: user.id, memberRole: 'OWNER' },
          update: {},
        });
        return existing;
      }
      return tx.organization.create({
        data: {
          name: account?.fullName ? `${account.fullName} Fleet` : 'My Fleet',
          ownerUserId: user.id,
          phone: account?.phone ?? null,
          email: account?.email ?? null,
          members: { create: { userId: user.id, memberRole: 'OWNER' } },
          settings: { create: {} },
        },
      });
    });
    // So the next access token carries orgId (design 9.1). Fail soft.
    await this.upstreams.setAccountOrg(user.id, org.id);
    return org.id;
  }
}
