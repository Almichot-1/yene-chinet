import { generateKeyPairSync } from 'crypto';
import { signAccessToken, verifyAccessToken, signServiceToken, verifyServiceToken, extractBearer } from '../src/tokens';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });

describe('tokens', () => {
  it('signs and verifies RS256 access tokens', () => {
    const { token } = signAccessToken({ userId: 'u1', role: 'CUSTOMER', privateKey, issuer: 'iss' });
    expect(verifyAccessToken(token, publicKey, 'iss')).toMatchObject({ id: 'u1', role: 'CUSTOMER', orgId: null });
  });
  it('rejects a token with the wrong issuer', () => {
    const { token } = signAccessToken({ userId: 'u1', role: 'CUSTOMER', privateKey, issuer: 'iss' });
    expect(() => verifyAccessToken(token, publicKey, 'other')).toThrow();
  });
  it('service tokens are bound to the audience', () => {
    const t = signServiceToken('order-service', 'payment-service', 'x'.repeat(32));
    expect(verifyServiceToken(t, 'payment-service', 'x'.repeat(32)).caller).toBe('order-service');
    expect(() => verifyServiceToken(t, 'supply-service', 'x'.repeat(32))).toThrow();
  });
  it('extracts bearer tokens', () => {
    expect(extractBearer('Bearer abc')).toBe('abc');
    expect(extractBearer('Basic abc')).toBeNull();
  });
});
