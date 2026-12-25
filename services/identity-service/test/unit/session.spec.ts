import { generateKeyPairSync } from 'crypto';
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
process.env.JWT_PRIVATE_KEY = privateKey;

import { SessionService, hashRefreshToken } from '../../src/modules/auth/session.service';

function fakePrisma() {
  const sessions: any[] = [];
  let n = 0;
  return {
    sessions,
    session: {
      create: async ({ data }: any) => { const s = { id: `s${++n}`, revokedAt: null, replacedById: null, ...data }; sessions.push(s); return s; },
      findUnique: async ({ where }: any) => {
        const s = sessions.find((x) => x.refreshTokenHash === where.refreshTokenHash);
        return s ? { ...s, account: { id: 'a1', role: 'CUSTOMER', orgId: null, status: 'ACTIVE', deletedAt: null } } : null;
      },
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const s of sessions) {
          const match = (!where.id || s.id === where.id) && (!where.familyId || s.familyId === where.familyId) && (where.revokedAt !== null || s.revokedAt === null) && (!where.refreshTokenHash || s.refreshTokenHash === where.refreshTokenHash);
          if (match) { Object.assign(s, data); count += 1; }
        }
        return { count };
      },
      update: async ({ where, data }: any) => Object.assign(sessions.find((s) => s.id === where.id), data),
    },
  };
}

describe('SessionService', () => {
  const account = { id: 'a1', role: 'CUSTOMER', orgId: null };

  it('rotates a refresh token and returns a new pair', async () => {
    const prisma = fakePrisma();
    const svc = new SessionService(prisma as any);
    const first = await svc.issue(account);
    const second = await svc.rotate(first.tokens.refresh.token);
    expect(second.tokens.refresh.token).not.toBe(first.tokens.refresh.token);
    const old = prisma.sessions.find((s) => s.refreshTokenHash === hashRefreshToken(first.tokens.refresh.token));
    expect(old.revokedReason).toBe('ROTATED');
  });

  it('revokes the whole family when a rotated token is reused', async () => {
    const prisma = fakePrisma();
    const svc = new SessionService(prisma as any);
    const first = await svc.issue(account);
    const second = await svc.rotate(first.tokens.refresh.token);
    await expect(svc.rotate(first.tokens.refresh.token)).rejects.toMatchObject({ status: 401, code: 'REFRESH_TOKEN_REVOKED' });
    await expect(svc.rotate(second.tokens.refresh.token)).rejects.toMatchObject({ status: 401 });
    expect(prisma.sessions.every((s) => s.revokedAt)).toBe(true);
  });

  it('rejects an unknown refresh token', async () => {
    const svc = new SessionService(fakePrisma() as any);
    await expect(svc.rotate('nope-nope-nope')).rejects.toMatchObject({ status: 401, code: 'INVALID_REFRESH_TOKEN' });
  });
});
