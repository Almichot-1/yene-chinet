import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'crypto';
import { config } from '../config';

/**
 * Phone privacy (design 9.5): phones are stored encrypted (AES-256-GCM)
 * with an HMAC hash column for lookup.
 */
const key = (() => {
  const raw = config.PII_ENCRYPTION_KEY;
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) {
    // Derive a 32-byte key from whatever was supplied (dev convenience).
    return createHmac('sha256', 'yc-pii').update(raw).digest();
  }
  return buf;
})();

export const hashPii = (value: string): string => createHmac('sha256', key).update(value).digest('hex');

export function encryptPii(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptPii(payload: string): string {
  const [v, iv, tag, data] = payload.split(':');
  if (v !== 'v1') throw new Error('Unknown PII payload version');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}
