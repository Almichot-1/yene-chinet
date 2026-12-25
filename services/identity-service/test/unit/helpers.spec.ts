import { normalizeEthiopianPhone, assertPin } from '../../src/common/phone';
import { encryptPii, decryptPii, hashPii } from '../../src/common/pii';
import { mapSignupRole } from '../../src/modules/auth/auth.service';

describe('helpers', () => {
  it('normalizes Ethiopian phones', () => {
    expect(normalizeEthiopianPhone('0911223344')).toBe('+251911223344');
    expect(normalizeEthiopianPhone('251911223344')).toBe('+251911223344');
    expect(() => normalizeEthiopianPhone('12345')).toThrow();
  });
  it('keeps the old 4-digit PIN rule', () => {
    expect(() => assertPin('1234')).not.toThrow();
    expect(() => assertPin('12a4')).toThrow();
  });
  it('encrypts phones reversibly and hashes deterministically', () => {
    const enc = encryptPii('+251911223344');
    expect(enc).not.toContain('911223344');
    expect(decryptPii(enc)).toBe('+251911223344');
    expect(hashPii('+251911223344')).toBe(hashPii('+251911223344'));
  });
  it('maps old signup roles and blocks privileged self-signup', () => {
    expect(mapSignupRole('company')).toBe('CUSTOMER');
    expect(mapSignupRole('driver')).toBe('DRIVER');
    expect(() => mapSignupRole('ADMIN')).toThrow();
    expect(() => mapSignupRole('AGENT')).toThrow();
  });
});
