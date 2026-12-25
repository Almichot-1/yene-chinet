# Yene-Chinet — microservices monorepo

Real-time freight delivery and logistics platform (AASTU capstone). This repository
implements `docs/microservices/Yene-Chinet_Microservices_Design.md`: **10 business
services + 2 edge gateways**, 5 client apps, shared packages, infrastructure and CI.

```
apps/        customer-app, driver-app, agent-app (Flutter) · admin-web, fleet-web (React + Vite)
services/    api-gateway, realtime-gateway, identity, customer, supply, fleet, order,
             matching, trip, payment, notification, admin  (NestJS + Prisma, one DB each)
packages/    events, contracts, auth-kit, kafka-kit, storage-kit, observability, config
infra/       docker (compose init scripts), k8s (manifests), monitoring (Prometheus rules)
docs/        microservices/ (design, diagrams, images), CONVENTIONS.md (cross-service contract)
```

## Stack

Node.js 20 + TypeScript, NestJS 11, Prisma 6 + PostgreSQL 16 (one database per service),
Kafka (Redpanda locally) with a transactional outbox and idempotent consumers, Redis 7
(GEO, locks, cache, Socket.IO adapter), BullMQ, Socket.IO, MinIO/S3, Flutter, React + Vite.

## Quick start (local)

```bash
pnpm install                 # pnpm 12 workspaces
pnpm run build:packages      # shared libraries
pnpm run prisma:generate     # Prisma clients for every service
pnpm run build && pnpm test  # all services

docker compose up -d --build # whole system
```

| URL | What |
|---|---|
| http://localhost:3000/api/v1 | API Gateway (all REST calls) |
| http://localhost:3001 | Realtime Gateway (Socket.IO, token in `auth.token`) |
| http://localhost:9101 | MinIO console (minioadmin / minioadmin, local only) |
| http://localhost:8025 | Mailpit (emails) |

Host ports: Postgres 5440, Redis 6380, Kafka 19092, MinIO 9100. Local dev uses a fixed
OTP `123456` (identity `compose.env`, development only) and seeds a super admin
`admin@yenechinet.local` / `ChangeMe123!`. Change both before any shared deployment.

Smoke test through the gateway:

```bash
curl -s -X POST localhost:3000/api/v1/auth/register -H 'content-type: application/json' \
  -d '{"fullName":"Test User","phone":"0911223344","password":"1234"}'
curl -s -X POST localhost:3000/api/v1/auth/otp/verify -H 'content-type: application/json' \
  -d '{"phone":"0911223344","code":"123456"}'
curl -s -X POST localhost:3000/api/v1/auth/login -H 'content-type: application/json' \
  -d '{"phone":"0911223344","password":"1234"}'
curl -s -X POST localhost:3000/api/v1/auth/refresh -H 'content-type: application/json' \
  -d '{"refreshToken":"<refresh token from login>"}'
```

## Testing and the course assignment

- `TESTING_GUIDE.md`: how to start the system and test it (e2e script, admin web, demo checks).
- `docs/assignment/REQUIREMENTS_CHECK.md`: SWEG5107 assignment requirements, each with evidence.
- `docs/assignment/COMPONENTS.md`: components with provided/required interfaces, reuse, composition.
- `docs/assignment/diagrams/`: UML component diagram (ball-and-socket) and the four workflows.
- `docs/assignment/contracts/asyncapi.yaml`: AsyncAPI 3.0 contract for all 50 events
  (regenerate with `python3 packages/events/scripts/generate-contracts.py`).

## Conventions

Read `docs/CONVENTIONS.md` before changing a service: ports, error format, money in
integer santim, `Idempotency-Key`, outbox/consumer rules, the order saga, internal
REST contracts and Redis keys. Every service has `openapi.yaml`, `README.md`,
`.env.example`, `Dockerfile` and `/health/live` + `/health/ready`.

## Team split (design 12.4)

| Member | Owns |
|---|---|
| 1 | api-gateway, identity-service, fleet-service, apps/fleet-web |
| 2 | customer-service, supply-service, apps/customer-app, apps/driver-app, apps/agent-app |
| 3 | order-service, matching-service |
| 4 | payment-service, admin-service, apps/admin-web |
| 5 | trip-service, notification-service, realtime-gateway, shared packages |
