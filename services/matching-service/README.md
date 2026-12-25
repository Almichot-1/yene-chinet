# matching-service

Finds the best available drivers for an order and sends offers (design Section 5.8).
Port **3060**, database **matching_db**. Owner: Member 3 (design 12.4).

## What it does

1. Consumes `order.matching_requested` and starts a **match run** for the order.
2. `GEOSEARCH` on Redis `drivers:online:<city>` (written by supply-service), growing 5 → 10 → 20 km.
3. Drops drivers without a heartbeat (`driver:{id}:status` missing), already offered in this run,
   or over the old hourly job cap; asks supply-service `GET /internal/drivers/eligible` for KYC,
   vehicle, capacity, lock and active-trip checks.
4. Scores: distance 40 %, rating 20 %, completed trips 15 %, vehicle fit 15 %, idle time 10 %
   (+ old boosts/penalties: new driver, preferred driver, recent cancellation, cooldown).
5. Takes the top N (5), locks them in supply-service for 35 s, creates one `PENDING` offer per
   driver (expires in 30 s), publishes `matching.offer_created` and pushes `offer.new` to
   `driver:{driverId}` through realtime-gateway.
6. **First accept wins**: Redis lock + partial unique index `offers_one_accepted_per_order`.
   Other offers become `CANCELLED` (`offer.cancelled` pushed), locks are released,
   `matching.offer_accepted` is published.
7. If every offer expires or is rejected, the next batch runs; after 3 batches
   `matching.offer_exhausted` is published.

Every candidate considered is stored in `offer_attempts` with its score, factors and outcome
(`GET /admin/matching/runs/:orderId`).

Weights, radii, top N, TTLs and fairness limits live in `match_config` (versioned; each
`PATCH /admin/matching/config` stores a new version with the admin id and reason).

## Endpoints

| Method | Path | Who |
|---|---|---|
| GET | `/offers/me` | Driver — active offers |
| GET | `/offers?status=&page=&limit=` | Driver — history (old `/matching/offers`) |
| GET | `/offers/:id` | Driver, order owner, admin |
| POST | `/offers/:id/accept` | Driver — `Idempotency-Key` required |
| POST | `/offers/:id/reject` | Driver — `{ reason }` |
| GET | `/offers/orders/:orderId/eligible-drivers` | Customer (old customer-chooses-driver flow) |
| POST | `/offers/orders/:orderId/select-driver` | Customer — `{ driverUserId }` |
| GET | `/offers/orders/:orderId/status` | Customer — matching status |
| GET/PATCH | `/admin/matching/config` | Admin (PATCH needs `reason`) |
| GET/POST | `/admin/matching/surge` | Admin |
| GET | `/admin/matching/runs/:orderId` | Admin |
| GET | `/admin/matching/match-logs` | Admin (old match logs) |
| GET | `/admin/matching/metrics` | Admin (old ops metrics) |
| GET | `/internal/matching/runs/:orderId` | Service token or admin |
| GET | `/health/live`, `/health/ready`, `/metrics` | Probes |

Full contract: `openapi.yaml`.

## Events

* Publishes (outbox → `yc.matching.events`): `matching.offer_created`, `matching.offer_accepted`,
  `matching.offer_rejected`, `matching.offer_exhausted`.
* Consumes: `order.matching_requested`, `order.cancelled`, `trip.delivered`, `review.created`,
  plus `rating.updated` and `trip.cancelled` (driver-cancel penalty from the old engine).

## Background jobs (BullMQ)

| Queue / job | Purpose |
|---|---|
| `matching.offers` / `expire-due` | Fires when a batch expires: expire offers, release locks, next batch |
| `matching.offers` / `next-batch` | Next batch after a rejection or an empty batch |
| `matching.maintenance` / `sweep-expired` (15 s) | Safety net for lost timers |
| `matching.maintenance` / `surge-detect` (5 min) | Old surge rule (>20 open orders, <5 online drivers) or `surge_rules` |
| `matching.maintenance` / `clear-cancelled-recent` (1 h) | Clears the 24 h driver-cancel penalty |
| `matching.dlq` | Jobs that failed 3 times |

## Run

```bash
cp .env.example .env            # fill DATABASE_URL, REDIS_URL, KAFKA_BROKERS, JWT_PUBLIC_KEY_FILE
npx prisma generate
npx prisma migrate deploy       # applies prisma/migrations (incl. partial unique indexes)
npm run build && npm start      # or: npm run dev
npm test                        # unit tests (fakes for Redis, Prisma, HTTP)
```

With Docker: `docker compose up -d --build matching-service` from the monorepo root.

## Environment

See `.env.example`. Service-specific: `MATCHING_CITY`, `OSRM_BASE_URL`,
`MATCHING_EMPTY_BATCH_RETRY_SECONDS`, `MATCHING_SURGE_INTERVAL_SECONDS`, `MATCHING_JOBS_ENABLED`,
and the peer URLs `SUPPLY_SERVICE_URL`, `ORDER_SERVICE_URL`, `NOTIFICATION_SERVICE_URL`,
`REALTIME_GATEWAY_URL`.

## Layout

```
src/modules/matching/   engine.ts (algorithm), scoring.ts, match-config.ts, offer-view.ts,
                        repository.ts + prisma.repository.ts, surge.service.ts, jobs.ts,
                        offers.controller.ts, admin-matching.*, matching.module.ts
src/infra/              ports.ts (interfaces), adapters/ (supply/order/realtime/notify HTTP, Redis GEO,
                        fairness, accept lock, OSRM), prisma + messaging
src/events/consumers/   matching.consumer.ts
src/internal/           /internal/matching/*
test/unit/              scoring, engine (acceptance scenarios 4 and 5), offer-view
```
