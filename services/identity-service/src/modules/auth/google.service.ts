import { Injectable } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { ApiError } from '@yc/contracts';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';
import { AccountsService } from '../users/accounts.service';
import { AuthResult, AuthService, mapSignupRole } from './auth.service';
import { OtpService } from './otp.service';
import { ClientInfo, SessionService } from './session.service';

interface GoogleIdentity {
  sub: string;
  email: string | null;
  name: string;
}

/**
 * Google OAuth login (design 5.3 POST /auth/google). Ported from the old
 * runGoogleAuthFlow: a new Google user must verify a phone before an account exists.
 */
@Injectable()
export class GoogleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: AccountsService,
    private readonly auth: AuthService,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
  ) {}

  private client(): OAuth2Client {
    if (!config.GOOGLE_CLIENT_ID) throw ApiError.unavailable('Google login is not configured', 'GOOGLE_NOT_CONFIGURED');
    return new OAuth2Client(config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET, config.GOOGLE_REDIRECT_URI);
  }

  authUrl(state?: string): string {
    return this.client().generateAuthUrl({
      access_type: 'online',
      scope: config.GOOGLE_OAUTH_SCOPES.split(',').map((s) => s.trim()),
      prompt: 'select_account',
      ...(state ? { state } : {}),
    });
  }

  private async verifyIdToken(idToken: string): Promise<GoogleIdentity> {
    try {
      const ticket = await this.client().verifyIdToken({ idToken, audience: config.GOOGLE_CLIENT_ID });
      const p = ticket.getPayload();
      if (!p?.sub) throw new Error('missing sub');
      return { sub: p.sub, email: p.email ?? null, name: p.name ?? p.email ?? 'Google User' };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw ApiError.unauthorized('Invalid Google token', 'INVALID_GOOGLE_TOKEN');
    }
  }

  async withCode(code: string, role: string | undefined, client: ClientInfo) {
    const { tokens } = await this.client().getToken(code).catch(() => {
      throw ApiError.unauthorized('Invalid Google authorization code', 'INVALID_GOOGLE_CODE');
    });
    if (!tokens.id_token) throw ApiError.unauthorized('Google did not return an id_token', 'INVALID_GOOGLE_CODE');
    return this.withIdToken(tokens.id_token, role, client);
  }

  async withIdToken(
    idToken: string,
    role: string | undefined,
    client: ClientInfo,
  ): Promise<AuthResult | { requiresPhoneVerification: true; pendingToken: string }> {
    const g = await this.verifyIdToken(idToken);
    const link = await this.prisma.oauthAccount.findUnique({
      where: { provider_providerUserId: { provider: 'google', providerUserId: g.sub } },
      include: { account: { include: { roles: true } } },
    });
    let account = link?.account ?? null;
    if (!account && g.email) {
      const byEmail = await this.accounts.findByEmail(g.email);
      if (byEmail) {
        await this.prisma.oauthAccount.create({ data: { accountId: byEmail.id, provider: 'google', providerUserId: g.sub, email: g.email } });
        account = byEmail;
      }
    }
    if (account && account.status === 'ACTIVE') {
      const { tokens } = await this.sessions.issue(account, client);
      await this.prisma.account.update({ where: { id: account.id }, data: { lastLoginAt: new Date() } });
      return { user: this.accounts.toView(account), tokens };
    }
    if (account && account.status === 'SUSPENDED') throw ApiError.forbidden('Account is suspended', 'ACCOUNT_SUSPENDED');

    const pendingToken = jwt.sign(
      { typ: 'google_pending', sub: g.sub, email: g.email, name: g.name, role: mapSignupRole(role) },
      config.OTP_SECRET,
      { expiresIn: '15m' },
    );
    return { requiresPhoneVerification: true, pendingToken };
  }

  /** Step 1 (no code): send OTP to the phone. Step 2 (code): create/link the account and log in. */
  async verifyPhone(input: { pendingToken: string; phone: string; code?: string; password?: string }, client: ClientInfo) {
    let pending: { sub: string; email: string | null; name: string; role: string };
    try {
      pending = jwt.verify(input.pendingToken, config.OTP_SECRET) as any;
      if ((pending as any).typ !== 'google_pending') throw new Error('typ');
    } catch {
      throw ApiError.unauthorized('Google sign-in session expired. Start again.', 'GOOGLE_PENDING_EXPIRED');
    }
    const { phoneHash } = this.accounts.phoneHash(input.phone);
    if (!input.code) {
      await this.auth.sendOtp(input.phone, 'GOOGLE_LINK');
      return { otpSent: true };
    }
    await this.otp.verify(phoneHash, 'GOOGLE_LINK', input.code);

    let account = await this.accounts.findByPhone(input.phone);
    if (!account) {
      const created = await this.accounts.create({
        fullName: pending.name,
        phone: input.phone,
        email: pending.email,
        role: pending.role as any,
        password: input.password ?? null,
        status: 'ACTIVE',
      });
      account = await this.accounts.findByPhone(input.phone);
      if (!account) throw ApiError.internal();
      void created;
    } else if (account.status === 'PENDING') {
      await this.prisma.account.update({ where: { id: account.id }, data: { status: 'ACTIVE' } });
      account.status = 'ACTIVE';
    }
    await this.prisma.oauthAccount.upsert({
      where: { provider_providerUserId: { provider: 'google', providerUserId: pending.sub } },
      create: { accountId: account.id, provider: 'google', providerUserId: pending.sub, email: pending.email },
      update: {},
    });
    const { tokens } = await this.sessions.issue(account, client);
    return { user: this.accounts.toView(account), tokens };
  }
}
