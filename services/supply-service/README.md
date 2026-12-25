# supply-service

Supply Service of Yene-Chinet (design Section 5.5): drivers, vehicles, documents,
field agents, KYC cases and driver online state. One service, one database
(`supply_db`), three modules with their own tables and tests:

| Module | Folder | Tables |
|---|---|---|
| driver | `src/modules/driver` | drivers, vehicles, driver_documents, driver_presence, driver_availability |
| agent | `src/modules/agent` | agents, agent_territories, onboarding_tasks, field_visits, commissions, agent_documents |
| kyc | `src/modules/kyc` | kyc_cases, kyc_documents, kyc_reviews, kyc_decisions, rejection_reasons |

Shared: `outbox_events`, `processed_events`, `idempotency_keys`. Port 3030.

## Run

```bash
# from the monorepo root (dependencies are installed by pnpm install at the root)
pnpm run build:packages
cd services/supply-service
cp .env.example .env            # fill in local values
npx prisma generate
npx prisma migrate deploy       # needs DATABASE_URL
npm run build && npm start      # or: npm run dev
npm test                        # unit tests (no DB, Redis or Kafka needed)
```

With Docker: `docker compose up -d --build supply-service` from the monorepo root.

## Key rules

* **Online state** (Redis, CONVENTIONS §8): `POST /drivers/me/online` adds the driver to GEO
  `drivers:online:<city>` and sets `driver:{id}:status=ONLINE` (TTL 90 s). The app sends
  `POST /drivers/me/location` every 30 s; a sweep every 30 s marks drivers without a heartbeat
  OFFLINE and publishes `supply.driver_offline`. KYC errors never block presence.
* **Matchable** (`GET /internal/drivers/eligible`): KYC approved (`VERIFIED`), identity + licence
  documents approved, active vehicle verified (registration/ownership/inspection + insurance approved,
  insurance not expired), online, not locked (`driver_lock:{id}`), not on an active trip, vehicle fits
  weight/volume/category. Rules ported from the old `syncDriverEligibility` and hard filter.
* **KYC**: `SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED | INFO_REQUESTED`; INFO_REQUESTED returns to
  SUBMITTED when the owner resubmits. Decisions are append-only rows in `kyc_decisions`; final cases can
  never be decided again (409). Approval updates the driver/vehicle in the same transaction. Approval of
  `VEHICLE_INSURANCE` schedules a BullMQ expiry reminder; a daily job expires old insurance.
* **Agents**: an agent registers a driver on site (`POST /agents/me/tasks` creates the driver account
  in Identity), records visits, uploads documents (storage-kit) and submits the task, which opens the
  driver's KYC cases. A task cannot be submitted without identity document, licence, vehicle
  registration and insurance. When all cases of a task are approved, one commission row is created and
  `supply.agent_commission_created` is published (Payment and Wallet credits the agent wallet).
* **Files**: pre-signed uploads to bucket `yc-kyc`; the service stores file keys only and returns
  short-lived signed download URLs.

## Events

Publishes: `supply.driver_registered`, `supply.driver_online`, `supply.driver_offline`,
`supply.kyc_submitted`, `supply.kyc_approved`, `supply.kyc_rejected`, `supply.agent_commission_created`.

Consumes: `identity.user.registered` (driver/agent row), `identity.user.suspended`, `fleet.org_verified`
(org truck KYC trigger), `fleet.driver_attached`, `order.assigned` (active trip), `trip.delivered`,
`trip.cancelled`, `trip.failed`, `review.created`, `rating.updated`.

## Calls to other services

* Identity `POST /internal/users` (agent creates driver accounts, admin creates agents), `GET /internal/users/:id`.
* Payment and Wallet `POST /internal/wallets/:userId/withdrawals` (agent commission payout).
* Notification `POST /internal/notifications` (`kyc_info_requested`, `insurance_expiring`, `insurance_expired`).

## Environment

See `.env.example`. Notable: `DEFAULT_CITY`, `CITIES`, `PRESENCE_TTL_SECONDS`, `DRIVER_LOCK_TTL_SECONDS`,
`AGENT_COMMISSION_SANTIM` (default 20000 = 200 ETB), `INSURANCE_REMINDER_DAYS`, `S3_*`, `QUEUE_ENABLED`.

API: `openapi.yaml`.
