import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { ApiError, PageParams, Role, Roles } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { maskPhone } from '@yc/observability';
import { config } from '../../config';
import { decryptPii, encryptPii, hashPii } from '../../common/pii';
import { normalizeEthiopianPhone, sanitizeEmail } from '../../common/phone';
import { PrismaService, Tx } from '../../infra/prisma.service';
import type { Account } from '../../../generated/prisma';

export interface AccountView {
  id: string;
  fullName: string;
  phone: string;
  email: string | null;
  role: string;
  roles: string[];
  status: string;
  locale: string;
  orgId: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface CreateAccountInput {
  fullName: string;
  phone: string;
  email?: string | null;
  role: Role;
  password?: string | null;
  status?: string;
  locale?: string;
  grantedBy?: string | null;
  /** Extra fields carried on identity.user.registered (old `company` signup). */
  companyName?: string | null;
  tinNumber?: string | null;
}

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: Outbox,
  ) {}

  toView(a: Account & { roles?: { roleCode: string }[] }): AccountView {
    return {
      id: a.id,
      fullName: a.fullName,
      phone: decryptPii(a.phoneEnc),
      email: a.email,
      role: a.role,
      roles: a.roles?.map((r) => r.roleCode) ?? [a.role],
      status: a.status,
      locale: a.locale,
      orgId: a.orgId,
      lastLoginAt: a.lastLoginAt?.toISOString() ?? null,
      createdAt: a.createdAt.toISOString(),
    };
  }

  phoneHash(rawPhone: string): { phone: string; phoneHash: string } {
    const phone = normalizeEthiopianPhone(rawPhone);
    return { phone, phoneHash: hashPii(phone) };
  }

  async findByPhone(rawPhone: string) {
    const { phoneHash } = this.phoneHash(rawPhone);
    return this.prisma.account.findUnique({ where: { phoneHash }, include: { credential: true, roles: true } });
  }

  async findByEmail(email: string) {
    return this.prisma.account.findUnique({ where: { email: sanitizeEmail(email) }, include: { credential: true, roles: true } });
  }

  async getById(id: string) {
    const a = await this.prisma.account.findFirst({ where: { id, deletedAt: null }, include: { roles: true } });
    if (!a) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    return a;
  }

  /** Creates the account (+credential, +role) and writes identity.user.registered to the outbox in the same transaction. */
  async create(input: CreateAccountInput, tx?: Tx): Promise<Account> {
    const { phone, phoneHash } = this.phoneHash(input.phone);
    const email = sanitizeEmail(input.email ?? undefined) ?? null;

    const run = async (db: Tx) => {
      const exists = await db.account.findUnique({ where: { phoneHash }, select: { id: true } });
      if (exists) throw ApiError.conflict('A user with this phone number already exists', 'PHONE_TAKEN');
      if (email) {
        const byEmail = await db.account.findUnique({ where: { email }, select: { id: true } });
        if (byEmail) throw ApiError.conflict('A user with this email already exists', 'EMAIL_TAKEN');
      }
      const account = await db.account.create({
        data: {
          fullName: input.fullName.trim(),
          phoneHash,
          phoneEnc: encryptPii(phone),
          email,
          role: input.role,
          status: input.status ?? 'PENDING',
          locale: input.locale ?? 'en',
          roles: { create: { roleCode: input.role, grantedBy: input.grantedBy ?? null } },
          ...(input.password
            ? { credential: { create: { passwordHash: await bcrypt.hash(input.password, config.BCRYPT_COST) } } }
            : {}),
        },
      });
      await this.outbox.add(
        db,
        'identity.user.registered',
        {
          userId: account.id,
          role: account.role,
          phone: maskPhone(phone),
          locale: account.locale,
          fullName: account.fullName,
          email: account.email,
          ...(input.companyName ? { companyName: input.companyName, tinNumber: input.tinNumber ?? null } : {}),
        } as any,
        { aggregateId: account.id, aggregateType: 'account' },
      );
      return account;
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  async setPassword(accountId: string, password: string): Promise<void> {
    const passwordHash = await bcrypt.hash(password, config.BCRYPT_COST);
    await this.prisma.credential.upsert({
      where: { accountId },
      create: { accountId, passwordHash },
      update: { passwordHash, passwordUpdatedAt: new Date() },
    });
  }

  async list(filter: { search?: string; role?: string; status?: string; ids?: string[] }, page: PageParams) {
    const where: any = { deletedAt: null };
    if (filter.role) where.role = filter.role;
    if (filter.status) where.status = filter.status;
    if (filter.ids?.length) where.id = { in: filter.ids };
    if (filter.search) {
      const s = filter.search.trim();
      const or: any[] = [{ fullName: { contains: s, mode: 'insensitive' } }, { email: { contains: s, mode: 'insensitive' } }];
      try {
        or.push({ phoneHash: hashPii(normalizeEthiopianPhone(s)) });
      } catch {
        /* not a phone */
      }
      where.OR = or;
    }
    const [rows, total] = await Promise.all([
      this.prisma.account.findMany({ where, include: { roles: true }, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.account.count({ where }),
    ]);
    return { items: rows.map((r) => this.toView(r)), total };
  }

  isStaff(role: string): boolean {
    return role === Roles.ADMIN || role === Roles.SUPER_ADMIN;
  }
}
