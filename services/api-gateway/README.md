# api-gateway

One public entry point for all clients (design 5.1 and 8.2). Port **3000**. No database.

Pipeline per request: body size limit (10 MB) → block `/internal/*` → route lookup
(`src/routing/route-table.ts`, the design 8.2 table plus admin sub-path routing to owning
services) → RS256 access-token check (public routes excepted) → rate limit (Redis fixed
window per user or IP; `/auth/*` and `/payments/*` stricter) → account-still-active check via
identity `GET /internal/users/:id/validate` (cached 60 s in Redis, fails open on outage) →
trusted headers `X-User-Id`, `X-User-Role`, `X-Org-Id`, `X-Request-Id`, `X-Correlation-Id`
(client copies are stripped) → proxy (path without `/api/v1`). Bodies are streamed untouched,
so the Chapa webhook signature still verifies.

## Run

```bash
cd services/api-gateway
cp .env.example .env
npm run build && npm start
npm test        # route table tests
```

Routes not in the design 8.2 table but needed: `/api/v1/users/*` → identity (design 5.3 lists
`GET /users/me`), `GET /api/v1/payments/callback` (public Chapa redirect, old feature).
