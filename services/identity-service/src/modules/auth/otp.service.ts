import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { Injectable } from '@nestjs/common';
import { ApiError } from '@yc/contracts';
import { config } from '../../config';
import { PrismaService } from '../../infra/prisma.service';

export type OtpPurpose = 'REGISTER' | 'LOGIN' | 'PASSWORD_RESET' | 'GOOGLE_LINK';

/** OTP rules (design 5.3): 6 digits, 5 minutes, max 5 tries, stored hashed. */
@Injectable()
export class OtpService {
  constructor(private readonly prisma: PrismaService) {}

  static hash(code: string): string {
    return createHmac('sha256', config.OTP_SECRET).update(code).digest('hex');
  }

  private bypassActive(): boolean {
    return config.OTP_BYPASS_ENABLED && config.NODE_ENV === 'development' && !!config.OTP_BYPASS_CODE;
  }

  generate(): string {
    if (this.bypassActive()) return config.OTP_BYPASS_CODE!;
    let code = '';
    for (let i = 0; i < config.OTP_LENGTH; i += 1) code += String(randomInt(0, 10));
    return code;
  }

  /** Send-rate limit per phone: 1 per 60 s and 5 per hour. */
  async assertCanSend(phoneHash: string, purpose: OtpPurpose): Promise<void> {
    const now = Date.now();
    const recent = await this.prisma.otpCode.findFirst({
      where: { phoneHash, purpose, createdAt: { gt: new Date(now - 60_000) } },
      select: { id: true },
    });
    if (recent) throw ApiError.tooMany('Please wait a minute before requesting another code', 'OTP_RATE_LIMITED');
    const lastHour = await this.prisma.otpCode.count({
      where: { phoneHash, createdAt: { gt: new Date(now - 3_600_000) } },
    });
    if (lastHour >= 5) throw ApiError.tooMany('Too many codes requested. Try again later.', 'OTP_RATE_LIMITED');
  }

  async issue(phoneHash: string, purpose: OtpPurpose, accountId?: string | null): Promise<string> {
    const code = this.generate();
    await this.prisma.otpCode.create({
      data: {
        phoneHash,
        purpose,
        accountId: accountId ?? null,
        codeHash: OtpService.hash(code),
        maxAttempts: config.OTP_MAX_ATTEMPTS,
        expiresAt: new Date(Date.now() + config.OTP_TTL_MINUTES * 60_000),
      },
    });
    return code;
  }

  /** Verifies against the latest open code; counts attempts; consumes on success. */
  async verify(phoneHash: string, purpose: OtpPurpose, code: string): Promise<void> {
    const otp = await this.prisma.otpCode.findFirst({
      where: { phoneHash, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp) throw ApiError.badRequest('No active verification code. Request a new one.', undefined, 'OTP_NOT_FOUND');
    if (otp.expiresAt < new Date()) throw ApiError.badRequest('Invalid or expired code', undefined, 'OTP_INVALID');
    if (otp.attempts >= otp.maxAttempts) {
      throw ApiError.tooMany('Too many verification attempts. Please request a new code.', 'OTP_ATTEMPTS_EXCEEDED');
    }
    const a = Buffer.from(OtpService.hash(String(code ?? '')));
    const b = Buffer.from(otp.codeHash);
    const match = a.length === b.length && timingSafeEqual(a, b);
    if (!match) {
      await this.prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
      throw ApiError.badRequest('Invalid or expired code', undefined, 'OTP_INVALID');
    }
    const consumed = await this.prisma.otpCode.updateMany({
      where: { id: otp.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (consumed.count === 0) throw ApiError.badRequest('Code already used', undefined, 'OTP_INVALID');
  }
}
