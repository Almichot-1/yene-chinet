# Components, interfaces, composition and reuse

Reference for assignment section 5. Diagram: `diagrams/component-diagram.png` (UML, ball-and-socket;
`component-diagram-detailed.png` shows every socket). Contracts: one OpenAPI 3.1 file per service
(`services/<name>/openapi.yaml`, 297 paths) and one AsyncAPI 3.0 file for all events
(`docs/assignment/contracts/asyncapi.yaml`, generated from `packages/events/src/catalog.ts`).

## 1. Components and their interfaces

"Provided" = what other components or clients may call. "Required" = what the component needs from
others. Sync = REST with a service token (`/internal/*`); Async = Kafka events.

| # | Component | Responsibility | Provided interfaces | Required interfaces |
|---|---|---|---|---|
| 1 | **API Gateway** | Single entry point: routing, JWT check, rate limits, trusted headers | `REST /api/v1/*` (routes to every service) | Every service's public REST interface; Identity `GET /internal/users/:id/validate`; Redis (rate limits) |
| 2 | **Realtime Gateway** | Live WebSocket rooms: tracking, offers, alerts | Socket.IO rooms `user:`, `order:`, `driver:`, `dispatch`, `org:`; `POST /internal/realtime/emit` | Order `GET /internal/orders/:id` (room ownership); Kafka topics (order, trip, matching, payment, supply); Redis (Socket.IO adapter) |
| 3 | **Identity** | Accounts, login, OTP, tokens, roles, sessions | `/auth/*`, `/users/*`, `/admin/users/:id/{suspend,roles,status}`; internal `/internal/users/*`; events `identity.*` | Notification `POST /internal/notifications` (OTP SMS); Kafka (outbox) |
| 4 | **Customer** | Customer profiles, addresses, contacts, preferences | `/customers/*`, `/admin/customers`; internal `/internal/customers/*`; event `customer.profile_updated` | Identity (names for admin lists); MinIO (profile photo); consumes `identity.user.registered` |
| 5 | **Supply** (driver · agent · kyc) | Drivers, vehicles, agents, KYC cases, online state | `/drivers/*`, `/agents/*`, `/kyc/*`, admin KYC/drivers/vehicles/agents; internal `/internal/drivers/{:id,eligible,online,stats}`, `/internal/drivers/:id/lock`, `/internal/kyc/cases`; events `supply.*` | Identity `POST /internal/users` (agent creates driver accounts); Payment `POST /internal/wallets/:userId/withdrawals`; Redis GEO + locks; MinIO (KYC files); consumes `identity.user.registered`, `fleet.*`, `order.assigned`, `trip.*`, `review.created`, `rating.updated` |
| 6 | **Fleet** | Fleet organizations, members, trucks, assignments, KPIs | `/fleet/*`, `/admin/orgs/*`; internal `/internal/orgs/*`; events `fleet.*` | Order `POST /internal/orders/:id/assign`; Identity `PATCH /internal/users/:id/org`; stats from Order, Trip and Payment; consumes `order.*`, `trip.delivered`, `supply.driver_*`, `wallet.credited` |
| 7 | **Order & Pricing** | Freight orders, the 14-state lifecycle (saga orchestrator), quotes, rate catalog | `/orders/*`, `/quotes`, `/pricing/catalog`, `/admin/orders/*`, `/admin/pricing/*`, `/fleet/orgs/:orgId/orders`; internal `/internal/orders/*`; events `order.*`, `pricing.catalog_published` | Payment `POST /internal/payments/checkout`; Trip `POST /internal/trips/:id/confirmations`; Supply/Identity (driver card); OSRM (distance); MinIO (photos, contract PDF); consumes `payment.*`, `matching.*`, `trip.*`, `admin.dispute_*` |
| 8 | **Matching** | Find nearby eligible drivers, score them, send offers | `/offers/*`, `/admin/matching/*`; internal `/internal/matching/runs/:orderId`; events `matching.*` | Supply `GET /internal/drivers/eligible` and lock endpoints; Order `GET /internal/orders/:id`; Realtime emit; Redis GEO; consumes `order.matching_requested`, `order.cancelled`, `trip.delivered`, `trip.cancelled`, `review.created`, `rating.updated` |
| 9 | **Trip & Tracking** (+ review) | Trip execution, location, proofs, confirmations, ratings | `/trips/*`, `/reviews/*`, `/admin/trips`, `/admin/reviews`, `/fleet/orgs/:orgId/trips`; internal `/internal/trips/*`; events `trip.*`, `review.created`, `rating.updated` | Order `GET /internal/orders/:id`; Realtime emit (`trip.location`); OSRM (route, ETA); Redis; MinIO (proof photos); consumes `order.assigned`, `order.cancelled` |
| 10 | **Payment & Wallet** (payment adapter) | Chapa checkout, refunds, double-entry ledger, wallets, withdrawals | `/payments/*` (incl. public `POST /payments/webhooks/chapa`), `/wallet/*`, `/admin/{payments,wallets,withdrawals,ledger,transactions}`; internal `/internal/payments/*`, `/internal/wallets/*`; events `payment.*`, `wallet.credited`, `withdrawal.*` | Chapa (`initialize`, `verify`, `refund`; mock mode locally); Order `GET /internal/orders/:id`; Supply (driver approval before withdrawal); consumes `trip.delivered`, `order.cancelled`, `admin.dispute_*`, `supply.agent_commission_created` |
| 11 | **Notification** | E-mail, SMS, push and in-app messages from templates (en/am/om/ti) | `/notifications/*`, `/admin/notifications/*`; `POST /internal/notifications`; events `notification.sent/failed` | SMS gateway, FCM, SMTP (Mailpit locally); Realtime emit (in-app); Identity `GET /internal/users/:id/contact`; consumes every `yc.*.events` topic |
| 12 | **Admin & Trust** (report management) | Back office, append-only audit log, disputes, reports and exports | `/admin/*` (dashboard, users, audit-logs, exports, settings, broadcast, dispatch map, disputes), `/disputes/*`; events `admin.*` | Identity, Order, Trip, Supply, Payment (internal stats and lists); Notification (broadcast); MinIO (export files, dispute evidence); consumes every `yc.*.events` topic (audit copy) |
| — | **Clients** (5 apps) | Customer app, driver app, agent app (Flutter); admin web, fleet web (React) | User interfaces | `REST /api/v1/*`; Socket.IO; MinIO pre-signed upload URLs |
| — | **Shared libraries** (`packages/*`) | Reusable building blocks inside every service | `@yc/auth-kit` (guards, service tokens, internal client), `@yc/kafka-kit` (outbox, idempotent consumer, DLQ), `@yc/events` (catalog, envelope, contract validation), `@yc/contracts` (error format, idempotency, money), `@yc/storage-kit`, `@yc/observability`, `@yc/config` | Kafka, MinIO/S3 |

## 2. Common components (assignment section 6)

| Required | Component | How it is reusable |
|---|---|---|
| Notification | **notification-service** | Any service sends a message by template key through one interface: `POST /internal/notifications {templateKey, userId, data}`. Domain events also trigger sends with no caller code at all: order placed, payment received, offer, trip delivered, KYC approved or rejected, dispute, withdrawal. |
| Report management | **admin-service** reports | Exports of users, drivers, orders, trips and transactions, with filters (e.g. `status`, `from`, `to`). Excel (XLSX) and CSV formats. Runs as an async job with a signed download URL, or as a direct download. Also an audit-log report with filters. Orders get a contract **PDF** (order-service). |
| Payment integration | **payment-service** adapter | Chapa behind one adapter: `CHAPA_MODE=mock` (local and demo) or the Chapa test keys. No real money is used. The adapter is swappable; Telebirr would be a second implementation of the same interface. |
| Authentication and roles | **identity-service** + `@yc/auth-kit` | Phone + PIN, OTP, staff e-mail login, Google. Six roles: CUSTOMER, DRIVER, AGENT, FLEET_OWNER, ADMIN, SUPER_ADMIN. Every service enforces them with the same guard (`@Roles`, `@Internal`). |

## 3. Composition and integration

- **Composition style: event-driven + hierarchical.**
  - Services react to past-tense domain events (`payment.succeeded`, `trip.delivered`…).
  - Order & Pricing orchestrates the order saga on top of those events (hierarchical: one coordinator).
  - The gateways compose all services into one API and one realtime channel.
- **Integration patterns:**
  - *Mediated*: clients reach services only through the API Gateway and Realtime Gateway, and events go through Kafka.
  - *Loose coupling*:
    - Each service owns its own database; no shared tables.
    - Writes use the transactional outbox, and consumers are idempotent.
    - Sync calls have a 2 s timeout, retry GET only, and use a circuit breaker.
  - *Direct* REST is used only where an answer is needed now (e.g. Matching asks Supply which drivers are eligible). It always goes through `/internal/*` with a short-lived service token.

## 4. Reused (existing) components and why they were selected

Evaluation criteria: fit to the requirement, quality/maturity, licence and cost, ease of integration, and community/support.

| Reused component | Used for | Why selected |
|---|---|---|
| **Chapa** (test mode / mock) | Online payment | Ethiopian provider with ETB and mobile money. Has a sandbox and webhooks with signatures. Free test mode. |
| **Apache Kafka** (Redpanda locally) | Event bus | Partitioned, ordered per key (order id), replayable, standard in industry. Redpanda runs it as one light container (Apache-2.0 / BSL dev use). |
| **PostgreSQL 16** + **Prisma** | One database per service, migrations, typed queries | Mature and free. Prisma gives typed queries and versioned migrations per service. |
| **Redis 7** | GEO search for online drivers, locks, rate limits, Socket.IO adapter | One component covers four needs with built-in GEO commands; very fast. |
| **MinIO** (S3 API) | KYC documents, proof photos, exports | S3-compatible, so the same code runs on AWS S3 in production. Private buckets with pre-signed URLs. |
| **NestJS 11** | Service framework | Modules, dependency injection, guards. Every service has the same structure. |
| **Socket.IO** + Redis adapter | Live tracking and offers | Rooms, reconnection, and works across many pods through the Redis adapter. |
| **BullMQ** | Delayed jobs (offer expiry, payment timeout, auto-confirm, cleanups) | Reliable delayed and repeatable jobs on the Redis already in the stack. |
| **OSRM** | Road distance, route, ETA | Open source, OpenStreetMap data, no per-request fee. Falls back to haversine. |
| **Firebase Cloud Messaging**, SMS gateway, SMTP | Push, SMS, e-mail | Standard channels; each is optional and fails soft. |
| **Puppeteer / Chromium** | Contract PDF | Renders the old HTML contract layout to PDF. |
| **ExcelJS** | XLSX exports | Pure JavaScript, streams large sheets. |

## 5. Packaging

- Every deployable component has its own `Dockerfile`: 12 images, non-root user, health checks.
- `docker-compose.yml` runs the whole system: 12 services, Postgres with 10 databases, Redis, Redpanda, MinIO, Mailpit.
- `infra/k8s/` has Deployment, Service, migration Job, HPA and NetworkPolicy for each service.

## 6. Testing

| Level | Where | Count |
|---|---|---|
| Unit tests | `services/*/test/unit`, `packages/*/test` | 448+ (all pass) |
| Contract tests, producer side | `Outbox.add` validates every event against the AsyncAPI-derived schema, strictly in tests. Every service test that publishes an event is a producer contract check (8 services). | in the unit suites |
| Contract tests, consumer side | `services/payment-service/test/contract`, `services/order-service/test/contract`: each consumer must process events that carry only the contract's required fields | 8 |
| Contract consistency | `packages/events/test/contract.spec.ts`: catalog ↔ AsyncAPI ↔ schemas | 5 |
| Integration / end-to-end | `infra/e2e/order_flow.py` against the running stack: register → KYC → order → pay (mock Chapa) → match → trip → payout → ledger balanced | 17 steps |
| Web e2e | `apps/admin-web/tests` (Playwright) against the stack | 57 |
