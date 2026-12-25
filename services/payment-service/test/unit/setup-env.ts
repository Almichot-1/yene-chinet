process.env.SERVICE_NAME = 'payment-service';
process.env.DATABASE_URL = 'postgresql://x:y@localhost:5432/test_db';
process.env.KAFKA_ENABLED = 'false';
process.env.JOBS_ENABLED = 'false';
process.env.CHAPA_MODE = 'mock';
process.env.CHAPA_WEBHOOK_SECRET = 'test-webhook-secret';
process.env.LOG_LEVEL = 'silent';

// Test-only RS256 key pair (generated per run) so the HTTP tests can sign access tokens.
import { generateKeyPairSync } from 'crypto';
if (!process.env.JWT_PUBLIC_KEY) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  process.env.JWT_PUBLIC_KEY = publicKey;
  process.env.TEST_JWT_PRIVATE_KEY = privateKey;
}
