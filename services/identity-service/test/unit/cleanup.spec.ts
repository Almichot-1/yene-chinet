import { AuthCleanupService } from '../../src/modules/auth/cleanup.service';

describe('AuthCleanupService', () => {
  it('deletes expired sessions, old OTPs and old login attempts', async () => {
    const calls: any = {};
    const del = (name: string) => ({ deleteMany: async (args: any) => { calls[name] = args; return { count: 2 }; } });
    const svc = new AuthCleanupService({ session: del('session'), otpCode: del('otp'), loginAttempt: del('attempt') } as any);
    const now = new Date('2027-01-31T00:00:00Z');
    expect(await svc.run(now)).toEqual({ sessions: 2, otps: 2, attempts: 2 });
    expect(calls.session.where.OR[0].expiresAt.lt.toISOString()).toBe('2027-01-24T00:00:00.000Z');
    expect(calls.otp.where.createdAt.lt.toISOString()).toBe('2027-01-30T00:00:00.000Z');
    expect(calls.attempt.where.createdAt.lt.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});
