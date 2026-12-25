# Yene-Chinet — implementation conventions (read before writing a service)

This file is the shared contract between services. The design document
(`docs/microservices/Yene-Chinet_Microservices_Design.md`) is the source of truth
for structure; this file fixes the details the design leaves open so that the
services fit together. **The old backend wins on business logic that already works**
(old code: `../work/Yene-chinet-backend-main/`, inventory: `../work/old-features.md`).

Hard rules: **no git commands ever**, no secrets in files, no new features that are in
neither the old code nor the design, do not touch other services' folders.

## 1. Reference implementation

`services/identity-service` and `services/api-gateway` are complete. Copy their
patterns exactly:

| Concern | Where to look |
|---|---|
| package.json / tsconfig / jest / Dockerfile / .env.example | `services/identity-service/` |
| Env schema (`baseEnvSchema.merge(databaseEnvSchema).extend({...})`) | `identity-service/src/config.ts` |
| Prisma client (custom output `../generated/prisma`) | `identity-service/prisma/schema.prisma`, `src/infra/prisma.service.ts` |
| Kafka bus + outbox relay + consumer start | `identity-service/src/infra/messaging.module.ts` |
| Writing an event in the same DB transaction | `identity-service/src/modules/users/accounts.service.ts` (`this.outbox.add(tx, ...)`) |
| Controllers, Zod validation, success envelope | `identity-service/src/modules/auth/auth.controller.ts` |
| Roles / Public / Internal / InternalOr guards | `@yc/auth-kit` (`packages/auth-kit/src/guards.ts`) |
| Service-to-service REST client | `@yc/auth-kit` `InternalClient` (2 s timeout, GET retry ×2, circuit breaker, service token) |
| Error format, `ok()`, `paged()`, `parsePage()`, `zod()`, money helpers, status enums, `IdempotencyInterceptor` | `@yc/contracts` |
| Event names, topics, payload types, envelope, realtime names | `@yc/events` |
| Pre-signed uploads (replaces ImgBB) | `@yc/storage-kit` |
| Logger, correlation middleware, health/metrics | `@yc/observability` |
| Unit tests with a fake Prisma | `identity-service/test/unit/*.spec.ts` |
| Route table (which public path reaches your service) | `services/api-gateway/src/routing/route-table.ts` |

Shared packages are built (`packages/*/dist`). **Do not edit `packages/*`.** If a
package is missing something, implement it locally in your service and report it.

**Dependencies are already installed** for every service (see each `package.json`).
**Do not run `pnpm install` / `pnpm add`** (parallel installs corrupt the lockfile).
If you truly need a new dependency, write the need in your final report.

## 2. Standard service layout (design 12.2)

```
services/<name>/
  src/main.ts  src/app.module.ts  src/config.ts
  src/infra/prisma.service.ts  src/infra/messaging.module.ts
  src/modules/<module>/        controller, service, dto (zod), repository if useful
  src/events/producers/        helpers that call outbox.add (optional)
  src/events/consumers/        idempotent handlers (EventConsumer from @yc/kafka-kit)
  src/internal/                /internal/* controllers (@Internal())
  src/health/                  extra readiness checks if any (DB+Kafka already registered)
  prisma/schema.prisma  prisma/migrations/20261224000000_init/migration.sql  prisma/migrations/migration_lock.toml
  test/unit/ test/integration/ test/contract/
  openapi.yaml  Dockerfile  .env.example  compose.env  README.md
```

* Generate the init migration **without a database**:
  `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script -o prisma/migrations/20261224000000_init/migration.sql`
  (script `prisma:migration:init` in package.json) and keep `migration_lock.toml`.
* Every table and multi-word column is snake_case via `@@map` / `@map` (design 8.1).
* Every service that publishes has `OutboxEvent` (table `outbox_events`); every
  service that consumes has `ProcessedEvent` (table `processed_events`). Copy the two
  models from identity's schema verbatim. Services with `@Idempotent()` routes add:

```prisma
model IdempotencyKey {
  key          String
  scope        String
  requestHash  String   @map("request_hash")
  statusCode   Int      @map("status_code")
  responseBody Json     @map("response_body")
  createdAt    DateTime @default(now()) @map("created_at")
  @@id([key, scope])
  @@map("idempotency_keys")
}
```
  and provide `{ provide: IDEMPOTENCY_STORE, useFactory: (p: PrismaService) => prismaIdempotencyStore(p.idempotencyKey), inject: [PrismaService] }`
  plus `{ provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }`. NOTE: the
  store helper looks up `where: { key_scope: { key, scope } }`, which matches `@@id([key, scope])`.
* `npm run build` (= `tsc -p tsconfig.build.json`) and `npm test` (jest) must pass.
  Logic coverage target 80% for domain modules (state machines, money, pricing, scoring).

## 3. Ports, hosts, databases

| Service | Port | DB | Host name in Compose |
|---|---|---|---|
| api-gateway | 3000 | – | api-gateway |
| realtime-gateway | 3001 | – | realtime-gateway |
| identity-service | 3010 | identity_db | identity-service |
| customer-service | 3020 | customer_db | customer-service |
| supply-service | 3030 | supply_db | supply-service |
| fleet-service | 3040 | fleet_db | fleet-service |
| order-service | 3050 | order_db | order-service |
| matching-service | 3060 | matching_db | matching-service |
| trip-service | 3070 | trip_db | trip-service |
| payment-service | 3080 | payment_db | payment-service |
| notification-service | 3090 | notification_db | notification-service |
| admin-service | 3100 | admin_db | admin-service |

`serviceUrl('<name>')` from `@yc/config` resolves `<NAME>_URL` env (set in
docker-compose) or `http://localhost:<port>`. Service-specific env for Compose goes in
**your own** `services/<name>/compose.env` (dev placeholders only) — never edit
`docker-compose.yml` (report needed changes instead).

## 4. HTTP conventions

* Services serve paths **without** `/api/v1` (the gateway strips it). E.g. order-service
  serves `POST /orders`.
* Success: `ok(data, message?)` → `{ success: true, data, message? }`. Lists: `paged(items, {page, limit, total})`
  → `{ success: true, data: [...], meta: { page, limit, total } }`. Query `?page=1&limit=20` (use `parsePage`).
* Errors: throw `ApiError.*` (or let Zod/Prisma errors bubble). The global `HttpErrorFilter`
  renders `{ error: { code, message, details, requestId } }`. Use UPPER_SNAKE codes
  (e.g. `OFFER_ALREADY_TAKEN`, `INVALID_ORDER_STATE`). 400 validation, 401, 403, 404,
  409 conflict/idempotency, 422 business rule, 429, 5xx.
* Auth: global guard = deny by default. `@Public()` for public routes; `@Roles('ADMIN')`
  (SUPER_ADMIN passes ADMIN checks); `@Internal()` for service-token-only routes (all
  `/internal/*` are internal automatically); `@InternalOr('ADMIN')` for "Internal / Admin".
  `@CurrentUser() user: AuthUser` → `{ id, role, orgId, jti }`. **Ownership checks in the
  service** (e.g. `order.customerId === user.id`) — design 9.1.
* Roles are the design values: `CUSTOMER, DRIVER, AGENT, FLEET_OWNER, ADMIN, SUPER_ADMIN`.
  The user id everywhere (customerId, driverId, agentUserId…) is the **Identity account id**.
  A driver's `driverId` **is** their account id (one driver row per account) — keep it that way.
* `Idempotency-Key` header is required (`@Idempotent()`) on POSTs that create money or
  state: order create, checkout, refund, withdrawals, offer accept, dispute open, ledger adjustment.
* Money in APIs, DB and events: **integer santim** in fields named `...Santim`, plus
  `currency: "ETB"`. Convert old ETB floats once with `etbToSantim`. Never store floats.
* Dates: ISO 8601 UTC strings. JSON camelCase.
* Admin actions: require a `reason` where the design says "audited"/"sensitive", and
  record them through the event the service publishes (Admin and Trust stores the audit copy).

## 5. Events (Kafka)

* Publish only via the outbox (`outbox.add(tx, eventType, payload, { aggregateId, aggregateType })`)
  inside the same `prisma.$transaction` as the state change. `aggregateId` = entity id
  (orderId for order events, etc.) — it is the partition key.
* Consume with `EventConsumer` (`@yc/kafka-kit`): `groupId` = your service name, topics =
  the topics of the events you handle, `processed: lifecycle.processedStore()`. Register it
  with `MessagingLifecycle.registerConsumer(consumer)` from a provider's `onModuleInit`
  (the lifecycle starts consumers after Kafka connects). Handlers must be idempotent.
* Payload types are in `packages/events/src/catalog.ts`. Required fields must be filled.
  Extra optional fields listed there may be used. Do not invent new event types; if you
  need one, use an internal REST call instead and report it.
* Who consumes what (beyond design 6.2, these extra consumers are agreed):
  - supply-service also consumes `order.assigned`, `trip.delivered`, `trip.cancelled`, `trip.failed`
    (to keep `driver.activeTripId` / "not on an active trip") and `review.created`/`rating.updated` (rating cache).
  - realtime-gateway consumes order/trip/matching/payment/supply events to push socket messages.
  - notification-service and admin-service consume all `yc.*.events` topics.

## 6. The order saga (design 6.5, 7.2) — exact semantics

Order status values: `DRAFT, QUOTED, AWAITING_PAYMENT, SEARCHING, NO_DRIVER, ASSIGNED, PICKED_UP,
IN_TRANSIT, DELIVERED, COMPLETED, DISPUTED, REFUND_PENDING, REFUNDED, CANCELLED`
(`OrderStatus` in `@yc/contracts`). Only order-service writes them, through one transition
table in `order-state.machine.ts`; every change writes `order_status_history`.

1. `POST /orders` creates the order and quote in one DB transaction → status `QUOTED`
   (DRAFT is transient), publishes `order.created`. Draft/quoted orders expire after 24 h → `CANCELLED`.
2. `POST /orders/:id/checkout` (Idempotency-Key) → order-service calls payment-service
   `POST /internal/payments/checkout` → status `AWAITING_PAYMENT`, returns `{ paymentId, checkoutUrl, txRef }`.
   Unpaid after 30 min → `CANCELLED`. (Clients may also call `POST /payments/checkout {orderId}`
   directly; payment-service then reads the order snapshot via `GET /internal/orders/:id`.)
3. `payment.succeeded` → `SEARCHING`, publish `order.matching_requested`.
   `payment.failed` → stays `AWAITING_PAYMENT` (customer can retry checkout).
4. Matching sends offers. `matching.offer_accepted` → `ASSIGNED`, publish `order.assigned`
   with a **tripId generated by order-service** (UUID); trip-service creates the trip with that id.
   `matching.offer_exhausted` → `NO_DRIVER`. `POST /orders/:id/retry-match` → `SEARCHING` again.
5. Trip: `ASSIGNED → DRIVER_EN_ROUTE → ARRIVED_PICKUP → PICKED_UP → IN_TRANSIT → ARRIVED_DROPOFF → DELIVERED`
   (+ `CANCELLED`, `FAILED`). Pickup needs driver photo proof **and** customer confirm (customer calls
   `POST /orders/:id/confirm-pickup`; order-service forwards to trip-service
   `POST /internal/trips/:tripId/confirmations {stage:"PICKUP", by:"CUSTOMER"}`), or auto-confirm after
   10 min (flag `autoConfirmed`). Only then trip-service publishes `trip.picked_up` (trip → IN_TRANSIT).
   Same for delivery: proof + `POST /orders/:id/confirm-delivery` (or 10-min auto-confirm) → `trip.delivered`.
   `trip.started` is published when the trip leaves `ASSIGNED`.
6. order-service on `trip.picked_up` → `PICKED_UP` then `IN_TRANSIT` (two history rows), publish `order.picked_up`.
   On `trip.delivered` → `DELIVERED`, publish `order.delivered`. After the 48 h dispute window with
   no dispute → `COMPLETED`, publish `order.completed` (sweeper/delayed job).
7. payment-service on `trip.delivered` (once per order, idempotent) writes balanced ledger
   entries in one transaction — debit `PLATFORM_CLEARING` (total), credit `PLATFORM_REVENUE`
   (platform fee), credit `VAT_PAYABLE` (VAT), credit the driver wallet (driver earning =
   quote subtotal, the old rule) — then publishes `wallet.credited`. Agent commissions are
   credited on `supply.agent_commission_created` (debit `PLATFORM_COMMISSION_EXPENSE`, credit agent wallet).
8. Cancel (`POST /orders/:id/cancel`): free before `ASSIGNED`; after `ASSIGNED` a reason is
   required; after pickup → 422 `USE_DISPUTE`. If paid → `REFUND_PENDING` and publish
   `order.cancelled {paid:true, refundNeeded:true}` (+ `order.refund_requested`); payment-service
   refunds on `order.cancelled` when `refundNeeded` and publishes `payment.refunded` → order `REFUNDED`.
   Unpaid → `CANCELLED`. Matching cancels open offers on `order.cancelled`.
9. Driver cancels before pickup (`trip.cancelled` with `cancelledBy: "DRIVER"`) → order back to
   `SEARCHING`, publish `order.matching_requested` again (no extra charge).
10. Disputes (admin-service): allowed when the order is `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`
    (within 48 h) or `DISPUTED`. `admin.dispute_opened` → order `DISPUTED`; payment-service holds
    the driver credit. `admin.dispute_resolved`: `REFUND_CUSTOMER`/`PARTIAL` → order `REFUND_PENDING`,
    payment refunds `refundSantim` and reverses/adjusts the driver credit with reversing entries,
    then `payment.refunded` → `REFUNDED`; `PAY_DRIVER`/`CLOSE` → `COMPLETED` and the hold is released.
11. Reviews (trip-service): one per side per trip; allowed when the order is `DELIVERED` or
    `COMPLETED` (old app rule: rate after delivery) and the reviewer is a party.
12. Scheduled shipments (old feature): keep `scheduleType`/`pickupSchedule` on the order and pass
    `preferredDate` in `order.matching_requested`; matching may reserve a driver early. Reminders
    are BullMQ delayed jobs in order-service. Report anything not finished.

## 7. Internal REST contracts (service token, `/internal/*`)

Responses use the success envelope; `InternalClient` returns `data`. Implement exactly these
paths for your service and call others exactly like this.

**identity-service** (done): `GET /internal/users/:id`, `GET /internal/users/:id/contact`
→ `{id, fullName, phone, email, locale, role}`, `GET /internal/users/:id/validate`,
`GET /internal/users/lookup?phone=|email=`, `GET /internal/users?search&role&status&ids&page&limit`
(paged), `POST /internal/users {fullName, phone, role, email?, password?, sendStartLink?, createdBy?}`
→ `{user, created}`, `PATCH /internal/users/:id/org {orgId}`.

**customer-service**: `GET /internal/customers/:userId` → `{userId, fullName, email, companyName,
tinNumber, preferredLanguage, photoKey, addresses[]}`; `GET /internal/customers?ids=` (list).

**supply-service**:
* `GET /internal/drivers/:id` → `{driverId, userId, fullName, status, kycStatus, approved, online,
  activeTripId, orgId, ratingAvg, ratingCount, completedTrips, cancelledTrips, acceptanceRate,
  preferredLanguage, activeVehicle: {id, plateNumber, vehicleType, vehicleCategoryCode, capacityKg,
  capacityM3, brand, model, verified} | null}`
* `GET /internal/drivers/eligible?ids=a,b&vehicleCategory=&weightKg=&volumeM3=` → array of the same
  driver objects plus `{lastTripEndedAt, idleSince}` for drivers that are KYC approved, vehicle verified,
  online, not locked, not on an active trip, and whose vehicle fits.
* `POST /internal/drivers/:id/lock {orderId, ttlSeconds}` → `{locked: boolean}`; `DELETE /internal/drivers/:id/lock`.
* `GET /internal/drivers/online?bbox=|city=` → `[{driverId, lat, lng, heading, updatedAt, activeTripId}]` (dispatch map).
* `GET /internal/drivers/stats` → `{online, total, approved}`; `GET /internal/vehicles/:id`.

**fleet-service**: `GET /internal/orgs/:id`, `GET /internal/orgs/by-member/:userId`,
`GET /internal/orgs/:id/drivers` (driver ids).

**order-service**:
* `GET /internal/orders/:id` → order snapshot `{id, requestNo, customerId, status, scheduleType,
  pickupSchedule, pickup:{lat,lng,label,addressLine1,city,region}, dropoff:{...}, cargoType,
  cargoDescription, weightKg, volumeM3, vehicleCategoryCode, distanceKm, quote:{subtotalSantim,
  vatSantim, platformFeeSantim, totalSantim, currency, catalogVersion, lines[]}, driverId, vehicleId,
  tripId, orgId, paymentId, createdAt, updatedAt}`.
* `GET /internal/orders?ids=` / `?customerId=` (lists), `POST /internal/orders/:id/assign {driverId, truckId, orgId}`
  (fleet), `POST /internal/orders/:id/cancel {reason, actorId, actorRole}` (admin),
  `GET /internal/orders/stats` → `{active, today, byStatus}`.

**matching-service**: `GET /internal/matching/runs/:orderId` (also exposed to admins).

**trip-service**: `GET /internal/trips/by-order/:orderId`, `GET /internal/trips/:id`,
`POST /internal/trips/:id/confirmations {stage: "PICKUP"|"DELIVERY", by: "CUSTOMER"}`,
`GET /internal/trips/active` (dispatch map), `GET /internal/trips/stats`,
`POST /internal/trips/:id/cancel {reason, actorId, actorRole}` (admin).

**payment-service**: `POST /internal/payments/checkout {orderId, customerId, amountSantim,
subtotalSantim, vatSantim, platformFeeSantim, currency, customer:{fullName, email, phone}}` (header
`Idempotency-Key` forwarded) → `{paymentId, checkoutUrl, txRef, status}`;
`GET /internal/payments/by-order/:orderId`; `POST /payments/:id/refund` is `@InternalOr('ADMIN')`;
`POST /internal/wallets/:userId/ensure`; `GET /internal/payments/stats` → `{todayRevenueSantim, ...}`.

**notification-service**: `POST /internal/notifications {templateKey, userId?, to?:{phone?, email?},
channels?: ("in_app"|"push"|"sms"|"email")[], locale?, data}` → `{messageId}` (never blocks; queue).

**realtime-gateway**: `POST /internal/realtime/emit {rooms: string[], event, payload}`
(`RealtimeEmitRequest` in `@yc/events`). Fail soft: callers ignore errors.

**admin-service**: none required by others.

## 8. Redis keys (shared infrastructure, not data owner — design 7.1)

* `drivers:online:<city>` GEO set, member = driverId (Supply writes, Matching reads). Default city `addis-ababa`.
* `driver:{driverId}:status` = `ONLINE`, TTL 90 s, refreshed by each heartbeat/location (Supply).
* `driver:{driverId}:loc` JSON `{lat,lng,heading,speed,at}` TTL 90 s (Supply).
* `driver_lock:{driverId}` = orderId, TTL 35 s (Supply's lock endpoints; Matching calls them).
* `trip:{tripId}:loc` latest trip location (Trip).
* BullMQ queue names: `<service>.<purpose>` (e.g. `matching.offers`, `order.timeouts`).

## 9. Files (storage-kit)

Upload flow for every owner: `POST /<owner-path>/uploads` (or `.../upload-url`) with
`{contentType, sizeBytes, purpose}` → `presignUpload(...)` → client `PUT`s the file → client sends the
returned `fileId`/`key` in the business call → the service calls `verifyUploaded(key, kind)` and stores
the key. Downloads return `presignDownload(key)` (short-lived). Buckets: supply `yc-kyc`,
trip `yc-proofs`, order `yc-orders` (cargo photos + contract PDFs), customer `yc-profile`,
admin `yc-exports`, fleet `yc-fleet`. Call `ensureBucket()` on startup (ignore failures).

## 10. What to report back

Your final message must list: files/areas created, which old features (IDs from
`work/old-features.md`) you placed and where, design gaps and the choice you made, build and test
results (exact commands and pass counts), env vars you added to `compose.env`, and any dependency
you needed but did not have.
