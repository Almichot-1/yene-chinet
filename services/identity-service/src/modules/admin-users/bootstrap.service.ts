import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ALL_ROLES, Roles } from '@yc/contracts';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { assertStaffPassword } from '../../common/phone';
import { AccountsService } from '../users/accounts.service';

const ROLE_NAMES: Record<string, string> = {
  CUSTOMER: 'Customer', DRIVER: 'Driver', AGENT: 'Field agent', FLEET_OWNER: 'Fleet owner', ADMIN: 'Administrator', SUPER_ADMIN: 'Super administrator',
};

/** Seeds the six roles and (optionally) the first SUPER_ADMIN from env. Idempotent. */
@Injectable()
export class BootstrapService implements OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      for (const code of ALL_ROLES) {
        await this.prisma.role.upsert({ where: { code }, create: { code, name: ROLE_NAMES[code] }, update: {} });
      }
      if (config.SEED_ADMIN_EMAIL && config.SEED_ADMIN_PASSWORD && config.SEED_ADMIN_PHONE) {
        const existing = await this.accounts.findByEmail(config.SEED_ADMIN_EMAIL);
        if (!existing) {
          assertStaffPassword(config.SEED_ADMIN_PASSWORD);
          await this.accounts.create({
            fullName: 'Platform Super Admin',
            phone: config.SEED_ADMIN_PHONE,
            email: config.SEED_ADMIN_EMAIL,
            role: Roles.SUPER_ADMIN,
            password: config.SEED_ADMIN_PASSWORD,
            status: 'ACTIVE',
          });
          logger.info('Seeded SUPER_ADMIN account');
        }
      }
    } catch (err: any) {
      logger.error({ err: err?.message }, 'Bootstrap seed failed');
    }
  }
}
