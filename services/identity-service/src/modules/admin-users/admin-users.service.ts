import { Injectable } from '@nestjs/common';
import { ApiError, ALL_ROLES, Role, Roles } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { PrismaService } from '../../infra/prisma.service';
import { SessionService } from '../auth/session.service';
import { AccountsService, AccountView } from '../users/accounts.service';

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly sessions: SessionService,
    private readonly outbox: Outbox,
  ) {}

  /** Freeze an account: status SUSPENDED, all sessions revoked, identity.user.suspended published. */
  async suspend(id: string, actor: { id: string; role: string }, reason?: string): Promise<AccountView> {
    const target = await this.accounts.getById(id);
    if (target.role === Roles.SUPER_ADMIN && actor.role !== Roles.SUPER_ADMIN) {
      throw ApiError.forbidden('Only a Super Admin can suspend a Super Admin');
    }
    if (target.id === actor.id) throw ApiError.unprocessable('You cannot suspend your own account', 'SELF_ACTION');
    const updated = await this.prisma.$transaction(async (tx) => {
      const acc = await tx.account.update({
        where: { id },
        data: { status: 'SUSPENDED', suspendedAt: new Date(), suspendReason: reason ?? null },
        include: { roles: true },
      });
      await this.outbox.add(tx, 'identity.user.suspended', { userId: id, reason: reason ?? undefined }, { aggregateId: id, aggregateType: 'account' });
      return acc;
    });
    await this.sessions.revokeAllForAccount(id, 'SUSPENDED');
    return this.accounts.toView(updated);
  }

  /** Old PATCH /admin/users/:id/status (pending | verified | suspended | rejected, old or new values). */
  async setStatus(id: string, rawStatus: string, actor: { id: string; role: string }, reason?: string): Promise<AccountView> {
    const map: Record<string, string> = {
      pending: 'PENDING', verified: 'ACTIVE', active: 'ACTIVE', suspended: 'SUSPENDED', rejected: 'REJECTED',
      PENDING: 'PENDING', ACTIVE: 'ACTIVE', SUSPENDED: 'SUSPENDED', REJECTED: 'REJECTED',
    };
    const status = map[rawStatus];
    if (!status) throw ApiError.badRequest(`Unknown status ${rawStatus}`);
    if (status === 'SUSPENDED') return this.suspend(id, actor, reason);
    await this.accounts.getById(id);
    const updated = await this.prisma.account.update({
      where: { id },
      data: { status, ...(status === 'ACTIVE' ? { suspendedAt: null, suspendReason: null } : {}) },
      include: { roles: true },
    });
    if (status === 'REJECTED') await this.sessions.revokeAllForAccount(id, 'REJECTED');
    return this.accounts.toView(updated);
  }

  /** Change the primary role (with audit via identity.roles_changed, design 5.3). */
  async changeRole(id: string, newRole: Role, actor: { id: string; role: string }): Promise<AccountView> {
    if (!ALL_ROLES.includes(newRole)) throw ApiError.badRequest('Unknown role');
    if (newRole === Roles.SUPER_ADMIN && actor.role !== Roles.SUPER_ADMIN) {
      throw ApiError.forbidden('Only a Super Admin can grant SUPER_ADMIN');
    }
    const target = await this.accounts.getById(id);
    if (target.role === Roles.SUPER_ADMIN && actor.role !== Roles.SUPER_ADMIN) {
      throw ApiError.forbidden('Only a Super Admin can change a Super Admin');
    }
    const oldRole = target.role;
    if (oldRole === newRole) return this.accounts.toView(target);
    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.userRole.deleteMany({ where: { accountId: id, roleCode: oldRole } });
      await tx.userRole.upsert({
        where: { accountId_roleCode: { accountId: id, roleCode: newRole } },
        create: { accountId: id, roleCode: newRole, grantedBy: actor.id },
        update: {},
      });
      const acc = await tx.account.update({ where: { id }, data: { role: newRole }, include: { roles: true } });
      await this.outbox.add(tx, 'identity.roles_changed', { userId: id, oldRole, newRole }, { aggregateId: id, aggregateType: 'account' });
      return acc;
    });
    // Tokens carry the role, so force a new login.
    await this.sessions.revokeAllForAccount(id, 'ROLE_CHANGED');
    return this.accounts.toView(updated);
  }
}
