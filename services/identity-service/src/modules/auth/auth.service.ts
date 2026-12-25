import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { ApiError, LEGACY_ROLE_MAP, Role, Roles } from '@yc/contracts';
import { Outbox } from '@yc/kafka-kit';
import { maskPhone } from '@yc/observability';
import { config } from '../../config';
import { assertPin, assertStaffPassword, sanitizeEmail } from '../../common/phone';
import { PrismaService } from '../../infra/prisma.service';
import { logger } from '../../infra/messaging.module';
import { AccountsService, AccountView } from '../users/accounts.service';
import { Notifier } from './notifier';
import { OtpPurpose, OtpService } from './otp.service';
import { ClientInfo, SessionService, TokenPair } from './session.service';

export interface AuthResult {
  user: AccountView;
  tokens: TokenPair;
}

export const mapSignupRole = (role?: string): Role => {
  if (!role) return Roles.CUSTOMER;
  const mapped = (LEGACY_ROLE_MAP[role] ?? role) as Role;
  if (![Roles.CUSTOMER, Roles.DRIVER, Roles.FLEET_OWNER].includes(mapped as any)) {
    throw ApiError.forbidden('This role cannot be self-assigned', 'ROLE_NOT_ALLOWED');
  }
  return mapped;
};

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly notifier: Notifier,
    private readonly outbox: Outbox,
  ) {}

  // ------------------------------------------------------------------ register + OTP

  async register(input: {
    fullName: string;
    phone: string;
    password: string;
    email?: string | null;
    role?: string;
    companyName?: string | null;
    tinNumber?: string | null;
    locale?: string;
  }): Promise<{ user: AccountView; otpSent: boolean }> {
    const role = mapSignupRole(input.role);
    assertPin(input.password);
    const isCompany = input.role === 'company';
    if (isCompany && !input.companyName) throw ApiError.badRequest('companyName is required for company accounts');

    const account = await this.accounts.create({
      fullName: input.fullName,
      phone: input.phone,
      email: input.email,
      role,
      password: input.password,
      locale: input.locale,
      companyName: isCompany ? input.companyName : null,
      tinNumber: isCompany ? input.tinNumber : null,
    });
    const otpSent = await this.sendOtp(input.phone, 'REGISTER', account.id, account.locale, true);
    return { user: this.accounts.toView(account), otpSent };
  }

  /** Issues and delivers an OTP. `skipRateLimit` is used right after register. */
  async sendOtp(rawPhone: string, purpose: OtpPurpose, accountId?: string | null, locale?: string, skipRateLimit = false): Promise<boolean> {
    const { phone, phoneHash } = this.accounts.phoneHash(rawPhone);
    if (!skipRateLimit) await this.otp.assertCanSend(phoneHash, purpose);
    const code = await this.otp.issue(phoneHash, purpose, accountId);
    const sent = await this.notifier.sendOtp(phone, code, { userId: accountId ?? undefined, locale, purpose });
    await this.prisma.$transaction(async (tx) => {
      await this.outbox.add(tx, 'identity.otp_sent', { userId: accountId ?? undefined, phone: maskPhone(phone), purpose }, {
        aggregateId: accountId ?? phoneHash.slice(0, 32),
        aggregateType: 'account',
      });
    });
    return sent;
  }

  /** Public resend endpoint. Never reveals whether the phone exists. */
  async resendOtp(rawPhone: string, purpose: OtpPurpose): Promise<void> {
    const account = await this.accounts.findByPhone(rawPhone);
    if (purpose === 'REGISTER' && account?.status === 'ACTIVE') return;
    if (purpose !== 'REGISTER' && !account) return;
    await this.sendOtp(rawPhone, purpose, account?.id ?? null, account?.locale);
  }

  /** POST /auth/otp/verify: verify phone, set account ACTIVE, log the user in (old verify-otp behaviour). */
  async verifyRegistrationOtp(rawPhone: string, code: string, client: ClientInfo): Promise<AuthResult> {
    const account = await this.accounts.findByPhone(rawPhone);
    if (!account) throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    if (account.status === 'SUSPENDED') throw ApiError.forbidden('Account is suspended', 'ACCOUNT_SUSPENDED');
    await this.otp.verify(account.phoneHash, 'REGISTER', code);
    const updated = await this.prisma.account.update({
      where: { id: account.id },
      data: { status: 'ACTIVE', lastLoginAt: new Date() },
      include: { roles: true },
    });
    const { tokens } = await this.sessions.issue(updated, client);
    return { user: this.accounts.toView(updated), tokens };
  }

  // ------------------------------------------------------------------ login

  private async assertNotLocked(identifier: string): Promise<void> {
    const since = new Date(Date.now() - config.LOGIN_LOCK_MINUTES * 60_000);
    const failures = await this.prisma.loginAttempt.count({ where: { identifier, success: false, createdAt: { gt: since } } });
    if (failures >= config.LOGIN_MAX_FAILED) {
      throw ApiError.tooMany(`Too many failed attempts. Try again in ${config.LOGIN_LOCK_MINUTES} minutes.`, 'ACCOUNT_LOCKED');
    }
  }

  private async recordAttempt(identifier: string, success: boolean, accountId: string | null, ip?: string | null) {
    await this.prisma.loginAttempt.create({ data: { identifier, success, accountId, ip: ip ?? null } });
  }

  async login(input: { phone?: string; email?: string; password: string }, client: ClientInfo): Promise<AuthResult> {
    let account: Awaited<ReturnType<AccountsService['findByPhone']>>;
    let identifier: string;
    if (input.phone) {
      const { phoneHash } = this.accounts.phoneHash(input.phone);
      identifier = `phone:${phoneHash}`;
      await this.assertNotLocked(identifier);
      account = await this.accounts.findByPhone(input.phone);
    } else {
      const email = sanitizeEmail(input.email)!;
      identifier = `email:${email}`;
      await this.assertNotLocked(identifier);
      account = await this.accounts.findByEmail(email);
    }

    const ok = !!account?.credential && (await bcrypt.compare(input.password, account.credential.passwordHash));
    if (!account || !ok || account.deletedAt) {
      await this.recordAttempt(identifier, false, account?.id ?? null, client.ip);
      throw ApiError.unauthorized('Invalid credentials', 'INVALID_CREDENTIALS');
    }
    await this.recordAttempt(identifier, true, account.id, client.ip);
    return this.completeLogin(account, client);
  }

  async loginWithOtp(rawPhone: string, code: string, client: ClientInfo): Promise<AuthResult> {
    const account = await this.accounts.findByPhone(rawPhone);
    if (!account) throw ApiError.unauthorized('Invalid credentials', 'INVALID_CREDENTIALS');
    await this.otp.verify(account.phoneHash, 'LOGIN', code);
    // A verified OTP also proves the phone, so a PENDING account becomes ACTIVE.
    if (account.status === 'PENDING') {
      await this.prisma.account.update({ where: { id: account.id }, data: { status: 'ACTIVE' } });
      account.status = 'ACTIVE';
    }
    return this.completeLogin(account, client);
  }

  private async completeLogin(account: { id: string; status: string }, client: ClientInfo): Promise<AuthResult> {
    if (account.status === 'SUSPENDED') throw ApiError.forbidden('Account is suspended', 'ACCOUNT_SUSPENDED');
    if (account.status === 'REJECTED') throw ApiError.forbidden('Account was rejected', 'ACCOUNT_REJECTED');
    if (account.status !== 'ACTIVE') {
      throw ApiError.forbidden('Account is not verified. Please verify your phone first.', 'ACCOUNT_NOT_VERIFIED');
    }
    const updated = await this.prisma.account.update({
      where: { id: account.id },
      data: { lastLoginAt: new Date() },
      include: { roles: true },
    });
    const { tokens } = await this.sessions.issue(updated, client);
    return { user: this.accounts.toView(updated), tokens };
  }

  async refresh(refreshToken: string, client: ClientInfo): Promise<AuthResult> {
    const { account, tokens } = await this.sessions.rotate(refreshToken, client);
    const full = await this.accounts.getById(account.id);
    return { user: this.accounts.toView(full), tokens };
  }

  async logout(opts: { refreshToken?: string; accessJti?: string; accountId?: string }): Promise<void> {
    await this.sessions.revoke(opts);
  }

  // ------------------------------------------------------------------ password reset (old feature)

  async forgotPassword(input: { phone?: string; email?: string }): Promise<void> {
    const account = input.phone ? await this.accounts.findByPhone(input.phone) : await this.accounts.findByEmail(input.email!);
    if (!account) return; // do not reveal account existence
    const phone = this.accounts.toView(account).phone;
    try {
      await this.sendOtp(phone, 'PASSWORD_RESET', account.id, account.locale);
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 429) throw err;
      logger.warn({ err: err?.message }, 'Password reset OTP failed');
    }
  }

  async resetPassword(input: { phone: string; token: string; newPassword: string }): Promise<void> {
    const account = await this.accounts.findByPhone(input.phone);
    if (!account) throw ApiError.badRequest('Invalid or expired code', undefined, 'OTP_INVALID');
    if (this.accounts.isStaff(account.role)) assertStaffPassword(input.newPassword);
    else assertPin(input.newPassword);
    await this.otp.verify(account.phoneHash, 'PASSWORD_RESET', input.token);
    await this.accounts.setPassword(account.id, input.newPassword);
    await this.sessions.revokeAllForAccount(account.id, 'PASSWORD_RESET');
  }
}
