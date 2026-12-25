# identity-service

Accounts, login, OTP, tokens, roles and sessions (design Section 5.3). Port **3010**, database **identity_db**.

## Run

```bash
pnpm install                      # from the repo root
pnpm run build:packages           # shared packages
cd services/identity-service
cp .env.example .env              # fill in values
npx prisma generate
npx prisma migrate deploy         # needs DATABASE_URL
npm run build && npm start
npm test
```

With Docker: `docker compose up -d --build identity-service` from the repo root.

## Key rules

- Access token: JWT **RS256**, 15 min, claims `sub, role, orgId, jti`. Refresh token: random 256-bit, stored hashed, 30 days, rotated on every use; reuse of a rotated token revokes the whole family.
- Password: bcrypt cost 12. App users keep the old 4-digit PIN rule; staff accounts need 8+ characters.
- OTP: 6 digits, 5 minutes, max 5 tries, stored as HMAC. Sent through notification-service (`otp_code` template, SMS). Send limit 1/min and 5/hour per phone.
- Login lockout: 5 failed attempts per 15 minutes.
- Phones are stored AES-256-GCM encrypted with an HMAC hash column for lookup (design 9.5).
- First SUPER_ADMIN is created from `SEED_ADMIN_*` env on start (idempotent).

## Events

Publishes (outbox): `identity.user.registered`, `identity.user.suspended`, `identity.roles_changed`, `identity.otp_sent`. Consumes: none.

## Environment

See `.env.example`. Local Docker values are in `compose.env` (dev placeholders only).

## Old features kept outside the design table

`POST /auth/forgot-password`, `POST /auth/reset-password`, `GET /auth/google/url`, `GET|POST /auth/google/callback`, `POST /auth/google/verify-phone`, `PATCH /admin/users/:id/status`.
