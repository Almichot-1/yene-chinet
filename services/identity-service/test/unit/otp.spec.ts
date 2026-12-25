import { OtpService } from '../../src/modules/auth/otp.service';

function prismaWith(otp: any) {
  return {
    otpCode: {
      findFirst: async () => otp,
      update: async ({ data }: any) => { if (data.attempts?.increment) otp.attempts += 1; return otp; },
      updateMany: async () => { if (otp.consumedAt) return { count: 0 }; otp.consumedAt = new Date(); return { count: 1 }; },
    },
  };
}

describe('OtpService.verify', () => {
  const base = () => ({ id: 'o1', codeHash: OtpService.hash('123456'), attempts: 0, maxAttempts: 5, expiresAt: new Date(Date.now() + 60000), consumedAt: null });

  it('accepts the right code once', async () => {
    const otp = base();
    const svc = new OtpService(prismaWith(otp) as any);
    await expect(svc.verify('h', 'REGISTER', '123456')).resolves.toBeUndefined();
    expect(otp.consumedAt).not.toBeNull();
  });
  it('counts wrong attempts and locks after max', async () => {
    const otp = base();
    const svc = new OtpService(prismaWith(otp) as any);
    for (let i = 0; i < 5; i += 1) await expect(svc.verify('h', 'REGISTER', '000000')).rejects.toMatchObject({ code: 'OTP_INVALID' });
    await expect(svc.verify('h', 'REGISTER', '123456')).rejects.toMatchObject({ status: 429 });
  });
  it('rejects expired codes', async () => {
    const otp = { ...base(), expiresAt: new Date(Date.now() - 1) };
    await expect(new OtpService(prismaWith(otp) as any).verify('h', 'REGISTER', '123456')).rejects.toMatchObject({ code: 'OTP_INVALID' });
  });
});
