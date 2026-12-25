# Yene-Chinet — Microservices Architecture Design

**Project:** Yene-Chinet — Real-Time Freight Delivery and Logistics Platform
**Institution:** Addis Ababa Science and Technology University, Department of Software Engineering
**Document type:** Architecture and implementation design
**Status:** Design only — no service is implemented yet
**Version:** 1.0
**Date:** December 2026

---

## 1. Introduction

### 1.1 Purpose

This document gives the microservice architecture for Yene-Chinet. A microservice is a small, independent service. Each service does one job, owns its data, and runs in its own process.

The design has 10 business services and 2 edge gateways. Section 2 explains the service boundaries and the trade-offs behind them.

The document gives the full plan needed to build the system: services, data, APIs, events, diagrams, security, deployment, and a work plan.

### 1.2 Scope

The platform has these parts:

- **10 business services** that hold data and business logic: Identity, Customer, Supply (drivers, agents, KYC), Fleet, Order and Pricing, Matching, Trip and Tracking, Payment and Wallet, Notification, Admin and Trust.
- **2 edge services** with no database: API Gateway and Realtime Gateway.
- **5 client applications:** Customer Flutter app, Driver Flutter app, Agent Flutter app, Admin React dashboard, Fleet React portal.

The platform supports five user roles: customer, driver, field agent, fleet owner, and administrator.

This document is a **design**, not an implementation. No code, no database, and no deployment exists yet. A developer can implement each service from this document.

### 1.3 Technology stack

| Layer | Technology | Purpose |
|---|---|---|
| Backend language | Node.js 20 LTS, TypeScript | All services |
| Service framework | NestJS | Modules, dependency injection, guards |
| Database | PostgreSQL 16 | One database per business service (10) |
| ORM | Prisma | Schema, migrations, typed queries |
| Message bus | Apache Kafka (Redpanda for local dev) | Events between services |
| Cache and geo | Redis 7 | Geo search (GEO), locks, cache, socket adapter |
| Background jobs | BullMQ | Offers, reminders, reconciliation, cleanup |
| Realtime | Socket.IO | Live tracking, offers, notifications |
| Object storage | MinIO (local), S3 (production) | Photos and KYC documents |
| Mobile apps | Flutter and Dart | Customer, Driver, Agent |
| Web apps | React, Vite, TypeScript | Admin dashboard, Fleet portal |
| API Gateway | Kong, NGINX, or a NestJS gateway | One entry point for all clients |
| Containers | Docker, Kubernetes | Deployment |
| Observability | OpenTelemetry, Prometheus, Grafana, Loki | Traces, metrics, logs |
| CI/CD | GitHub Actions | Build, test, image, deploy |

---

## 2. Service Boundary Decisions

"More services" is not always better. Each service adds a deployment, a database, a pipeline, monitoring, and a network call that can fail. This section compares the options and records the boundary decisions.

### 2.1 Decision drivers

| # | Driver | Fact about this project |
|---|---|---|
| D1 | Team size | 5 students. Each person can own 2 services with good quality. |
| D2 | Time | About 16 weeks. Every service needs code, tests, CI, docs. |
| D3 | Traffic | Most services are low traffic. Only Matching, Trip location, and Payment callbacks need to scale. |
| D4 | Critical paths | Money (Payment + Wallet) and order flow must be correct. |
| D5 | Skill | First real microservice project. Event debugging and distributed tracing are new. |
| D6 | Budget | One small cluster. Every extra deployable adds memory and operations cost. |
| D7 | Evaluation | The system must show the full flow: order → pay → match → trip → payout. |

### 2.2 Options compared

| Criteria | A. Fine-grained (17 services) | B. Coarse-grained (5 services) | C. Selected design (10 services) |
|---|---|---|---|
| Deployables | 19 | 7 | 12 |
| Databases | 17 | 5 | 10 |
| Fit for 5 students | Poor. Each student owns 3–4 services and cannot test all well. | Good | Good. Each student owns 2 services. |
| Independent scaling | Best | Weak. Matching load forces scaling orders too. | Good. Matching, Trip, and Payment scale alone. |
| Failure isolation | High, but many failure points | Low | Good for critical paths |
| Data consistency | Many sagas and partial failures | Easy | Fewer sagas. Money is one transaction. |
| Network hops per order | High (10–12 hops) | Low | Medium (6–8 hops) |
| Operations cost | High (17 DBs, 19 pipelines) | Low | Medium (10 DBs, 12 pipelines) |
| Code duplication | Low | Low | Low. Shared libraries cover common code. |
| Real-world fit | Over-engineered for this scale | Under-engineered for money and scaling | Similar to a small startup at pilot stage |
| Demo risk | Many small services can break the demo | Order bundle becomes a monolith in disguise | Balanced |
| **Verdict** | Not selected: too many small services | Not selected: hides real boundaries | **Selected** |

### 2.3 Decision

**Use 10 business services and 2 edge gateways. Set boundaries by business workflow and consistency, not by entity.**

Rule for each boundary:
1. Same workflow, same team, same rate of change → **consolidate**.
2. Two pieces must stay correct together (for example, payment and ledger) → **consolidate**.
3. Different scaling need, different security boundary, or different client → **keep separate**.

### 2.4 Consolidation decisions and trade-offs

| # | Consolidation | Why consolidate | What we lose | How we limit the loss |
|---|---|---|---|---|
| M1 | Driver + Agent + Verification → **Supply Service** | One workflow: agent meets driver, collects documents, KYC is reviewed, driver goes online. Many shared states and IDs. Three tiny services mean three DBs and many sync calls for one journey. | Bigger service. A KYC bug can affect driver login state. | Three code modules: `driver`, `agent`, `kyc`. Each module has its own tables and tests. A KYC failure does not stop driver presence (Redis). |
| M2 | Order + Pricing → **Order and Pricing Service** | Pricing is called only by Order. Both are owned by one team. Quote snapshot must be saved in the same transaction as the order. | A rate catalog change needs an Order redeploy. Pricing cannot scale alone. | Pricing is a pure module with its own table set, catalog versions, and unit tests. Extract it later if you open a public pricing API. |
| M3 | Payment + Wallet → **Payment and Wallet Service** | Money must stay correct. Payment success, refund, ledger entry, and wallet balance can commit in one database transaction. This removes the hardest saga. | Larger, sensitive service. One team owns all money code. | Two modules (`payments`, `wallet`) with strict boundaries. Money rules in one pure module. High test coverage. Access limited to one owner and one backup. |
| M4 | Trip + Review → **Trip and Tracking Service** | A review exists only after a trip is delivered. It is a small table next to the trip and needs no own service. | Trust and moderation logic sits inside an operational service. | Review module is small and isolated. Moderation actions come from Admin and Trust through one endpoint. |
| M5 | Admin + Dispute → **Admin and Trust Service** | Dispute handling is back-office case management. It uses the same audit log, admin users, and dashboard. | Admin service now has user-facing endpoints (open dispute, add message). | Clear route split: `/disputes/*` for parties, `/admin/*` for staff. Extract Dispute later if case volume grows. |
| M6 | Media → **Object storage + shared `storage-kit`** | File metadata belongs to the owner (KYC files to Supply, trip proofs to Trip). A whole service for pre-signed URLs is too much. | No single place for virus scan and file policy enforcement. | `storage-kit` library checks type, size, and image rules. Private buckets. Each service checks access to its own files. Add a scanner job in the pipeline or a small media service later. |

### 2.5 Services kept separate, and why

| Service kept | Reason to keep it separate | Alternative considered |
|---|---|---|
| Identity | Security boundary. Every service trusts its tokens. Auth changes must not redeploy business services. | Merge into Customer: mixes password, OTP, and token logic with address data. Also Keycloak is a valid replace-later option. |
| Customer | Clear actor boundary and a separate mobile app. Small and stable. | Merge into Identity: adds profile concerns to the security service. |
| Fleet | Different client (web portal), different access model (org scoping), B2B product. Built in phase 3. | Merge into Supply: would make Supply own org permissions and analytics, and would mix two products. |
| Matching | Real-time load, Redis GEO, frequent algorithm changes, scales alone on bursts. | Merge into Order: couples high-load dispatch to the order database and the order team. |
| Notification | Fan-out to push, SMS, email, and in-app. Must never block an order. Scales on event volume. | Merge into Admin or Trip: a provider outage would hit business services. |
| Trip and Tracking | Highest write volume (location batches). Own retention and partitioning. | Merge into Order: order DB would grow with GPS points. |
| API Gateway, Realtime Gateway | Edge concerns: routing, TLS, rate limit, token check, WebSocket sessions. No business data. | Put routing in every app: no single entry, no central security. |

### 2.6 Cost of a wrong split

- **If the design is split too much:** each extra service adds about 1–2 weeks of real work (tests, CI, Dockerfile, DB, docs, monitoring). With 17 services, that is half the semester spent on plumbing, not features.
- **If the design is merged too much:** one team blocks another, and one failure takes down many features.
- **Cost to split later is low.** Each module has its own tables and talks through module interfaces. A module can move to its own service with its own database later. The event contracts stay the same.
- **Signals to split later:**
  - Pricing becomes a public API for other companies → extract Pricing.
  - Dispute volume needs its own support team → extract Dispute.
  - KYC needs a dedicated compliance team → extract Verification.
  - More than one team works on Supply → split Driver, Agent, and KYC.
  - File scanning and policy become a compliance requirement → add a Media Service.

### 2.7 Decision record

| Item | Value |
|---|---|
| Decision | Use 10 business services and 2 edge gateways |
| Date | December 2026 |
| Status | Accepted |
| Decided by | Project team |
| Revisit when | Pilot ends, team grows, or a split signal in Section 2.6 appears |

---

## 3. Architecture Overview

### 3.1 System context

![System context diagram](images/01-system-context.png)

**Users**

| Actor | Client | Main actions |
|---|---|---|
| Customer | Flutter app | Create an order, pay, track the truck, confirm pickup and delivery, rate, raise a dispute |
| Driver | Flutter app | Go online, receive offers, accept a trip, send proof photos, see earnings, withdraw |
| Field Agent | Flutter app | Register drivers on site, collect documents, send KYC cases, see commission |
| Fleet Owner | React portal | See the company fleet, assign loads to drivers and trucks, view revenue and use |
| Administrator | React dashboard | Dispatch map, approve KYC, manage users, watch payments and withdrawals, solve disputes, manage prices, view audit logs |

**Outside providers:** Chapa (payment, verify, refund), SMS gateway (OTP and alerts), Firebase Cloud Messaging (push), email provider (receipts), OpenStreetMap and OSRM (map, distance, route time), object storage (photos, documents).

### 3.2 High-level architecture

![High-level architecture diagram](images/02-high-level-architecture.png)

**Layer rules**

1. Clients call only the API Gateway. Live connections use the Realtime Gateway.
2. The gateway checks the token, applies rate limits, and adds a request ID and user headers.
3. Two ways to talk between services:
   - **Sync (REST):** when the caller needs an answer now. Example: Order asks Supply for driver status.
   - **Async (Kafka events):** when a state change must reach many services. Example: `payment.succeeded` reaches Order, Notification, and Admin and Trust.
4. A service reads only its own database. Other data comes from the owner service or from an event.
5. External providers are called only from the service that owns that concern.

### 3.3 Architecture principles

| # | Principle | What it means in this project |
|---|---|---|
| P1 | Merge by workflow, not by table | One service owns one business workflow and its data |
| P2 | Database per service | 10 services, 10 databases. No cross-database joins. |
| P3 | API first | Every capability is an HTTP endpoint or an event |
| P4 | Event-driven for side effects | Notify, credit, audit use events |
| P5 | Idempotent by design | Clients send `Idempotency-Key`; consumers ignore repeated events |
| P6 | Stateless services | State lives in Postgres, Redis, or Kafka |
| P7 | Fail soft | If Notification is down, order flow continues |
| P8 | Secure by default | Every endpoint needs a token and a role check; internal calls use service tokens or mTLS |
| P9 | Observable | Every request has a correlation ID; metrics and traces from every service |
| P10 | One repo, many deployables | Monorepo with pnpm workspaces; one image per service |

### 3.4 Service domains

| Domain | Services | Database |
|---|---|---|
| Edge | API Gateway, Realtime Gateway | None |
| People and supply | Identity, Customer, Supply, Fleet | 4 databases |
| Order and delivery | Order and Pricing, Matching, Trip and Tracking | 3 databases |
| Money | Payment and Wallet | 1 database |
| Trust and support | Notification, Admin and Trust | 2 databases |

---

## 4. Service Catalog

The diagram shows the services and the main sync calls between them.

![Service map diagram](images/03-service-map.png)

### 4.1 Service list

| # | Service | One-line job | Main data | Scale trigger |
|---|---|---|---|---|
| 0 | API Gateway | Single entry point for all clients | Config only | Requests per second |
| 0b | Realtime Gateway | WebSocket rooms for tracking, offers, alerts | None (Redis adapter) | Open connections |
| 1 | Identity Service | Accounts, login, tokens, roles | Accounts, sessions, roles, OTP | Login traffic |
| 2 | Customer Service | Customer profiles and saved addresses | Customers, addresses, preferences | Low |
| 3 | Supply Service | Drivers, agents, KYC, vehicles, online state | Drivers, vehicles, documents, KYC cases, agent tasks, commissions | Offers and presence updates |
| 4 | Fleet Service | Fleet companies, org members, assignments, reports | Organizations, members, org drivers and trucks, assignments, KPI snapshots | Low to medium |
| 5 | Order and Pricing Service | Freight orders and their price | Orders, items, status history, rate catalog, quotes | Order creation |
| 6 | Matching Service | Find nearby eligible drivers and send offers | Offers, match runs, surge rules | Matching bursts |
| 7 | Trip and Tracking Service | Trip execution, location, proof, ratings | Trips, events, locations, proofs, reviews | Location updates |
| 8 | Payment and Wallet Service | Chapa checkout, refunds, ledger, wallets, withdrawals | Payments, refunds, wallets, ledger entries, withdrawals | Payment callbacks |
| 9 | Notification Service | Push, SMS, email, in-app messages | Templates, messages, device tokens, delivery log | Event volume |
| 10 | Admin and Trust Service | Back office, audit, disputes, moderation, exports | Audit logs, disputes, settings, export jobs | Low |

### 4.2 File storage

Files live in private object storage (MinIO or S3). The shared `packages/storage-kit` library gives pre-signed upload and download URLs and checks file type and size. Supply owns KYC file metadata. Trip and Tracking owns proof photo metadata. Audit logs live in the Admin and Trust Service in the `audit_logs` table. They are not a separate service.

### 4.3 Agent role in the Supply Service

The field agent is a full user role. The Agent Flutter app uses the `agent` module of the Supply Service:

- Agent profile, territory, and status.
- Driver onboarding tasks assigned to the agent.
- Field visits with GPS location and time.
- KYC case submission to the `kyc` module.
- Commission record for each approved driver. Commission is paid from the Payment and Wallet Service after admin approval.

Why it belongs here: the agent starts the driver onboarding workflow, and KYC is the middle of that workflow. One service, one database, no network call between agent task and KYC case.

---

## 5. Service Specifications

All REST paths are under the gateway prefix `/api/v1/<module>/...`. Every endpoint needs a valid access token unless marked **Public**. Admin endpoints still live in the owning service and need the admin role.

### 5.1 API Gateway (Edge)

**Purpose:** one public entry point. It hides the internal network.

**Responsibilities**
- TLS termination through the ingress.
- Route by path prefix to the correct service (route table in Section 8.2).
- Validate the JWT access token. Reject bad or expired tokens with `401`.
- Add trusted headers: `X-User-Id`, `X-User-Role`, `X-Org-Id`, `X-Request-Id`, `X-Correlation-Id`.
- Rate limit per user and IP (Redis token bucket). Stricter on `/auth/*` and `/payments/*`.
- CORS allow-list for web apps.
- Request and response size limits (for example, 10 MB).
- Return the standard error format.

**Not responsible for:** business logic, database access, token issuing.
**Scaling:** stateless; 2 or more pods behind the ingress.

### 5.2 Realtime Gateway (Edge)

**Purpose:** keep WebSocket connections for live features.

| Room | Who joins | Events sent |
|---|---|---|
| `user:{userId}` | Any logged-in user | `notification.new`, `order.status`, `payment.status` |
| `order:{orderId}` | Customer of that order, admin | `trip.location`, `trip.status`, `order.status` |
| `driver:{driverId}` | The driver | `offer.new`, `offer.cancelled`, `trip.assigned` |
| `dispatch` | Admin users | `driver.location`, `order.created`, `trip.status` |
| `org:{orgId}` | Fleet owner members | `fleet.trip.status`, `fleet.driver.status` |

**Rules**
- The handshake carries the access token. The gateway verifies it and joins rooms by role.
- Identity comes from the token, not from client messages.
- Use `@socket.io/redis-adapter` so many pods share rooms.
- Clients may subscribe to a location room only for their own order.
- Every event has `eventId`, `type`, `timestamp`, and `payload`.

### 5.3 Identity Service

**Purpose:** own accounts, login, and access control.

**Owns:** `accounts`, `credentials`, `oauth_accounts`, `roles`, `permissions`, `user_roles`, `sessions`, `otp_codes`, `login_attempts`.

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/auth/register` | Public | Register with phone. Sends OTP. |
| POST | `/auth/otp/send` | Public | Send or resend OTP (rate limited) |
| POST | `/auth/otp/verify` | Public | Verify phone, set account active |
| POST | `/auth/login` | Public | Phone + password login |
| POST | `/auth/login/otp` | Public | Passwordless OTP login |
| POST | `/auth/google` | Public | Google OAuth login |
| POST | `/auth/refresh` | Refresh token | Rotate refresh token, return new access token |
| POST | `/auth/logout` | Bearer | Revoke session |
| GET | `/users/me` | Bearer | Current account and role |
| GET | `/users/:id` | Internal / Admin | Account lookup |
| POST | `/admin/users/:id/suspend` | Admin | Freeze an account |
| PATCH | `/admin/users/:id/roles` | Admin | Change role (with audit) |

**Rules**
- Access token: JWT, 15 minutes. Refresh token: random opaque string, 30 days, stored hashed, rotated on each use.
- Password hashing: Argon2id or bcrypt cost 12.
- OTP: 6 digits, 5 minutes, max 5 tries, stored hashed.
- Login lockout after 5 failed attempts per 15 minutes.
- Roles: `CUSTOMER`, `DRIVER`, `AGENT`, `FLEET_OWNER`, `ADMIN`, `SUPER_ADMIN`.
- `GET /internal/users/:id/validate` for the gateway, cached in Redis for 60 seconds.

**Publishes:** `identity.user.registered`, `identity.user.suspended`, `identity.roles_changed`, `identity.otp_sent`.
**Consumes:** none required. Verification state is read from Supply on demand.

### 5.4 Customer Service

**Purpose:** customer profile data and saved places.

**Owns:** `customers` (one per account), `addresses`, `contacts`, `preferences`.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/customers/me` | Customer | Profile |
| PATCH | `/customers/me` | Customer | Update name, language, photo |
| GET | `/customers/me/addresses` | Customer | List saved addresses |
| POST | `/customers/me/addresses` | Customer | Add address (label, lat, lng, text) |
| DELETE | `/customers/me/addresses/:id` | Customer | Remove address |
| GET | `/internal/customers/:id` | Internal | Lookup for Order and Notification |
| GET | `/admin/customers` | Admin | Search and list |

**Consumes:** `identity.user.registered` (creates the empty profile).
**Publishes:** `customer.profile_updated`.

### 5.5 Supply Service (Driver + Agent + KYC)

**Purpose:** manage the supply side of the market: drivers, their vehicles and documents, the agents who onboard them, and the KYC decisions.

This service has three modules. Each module has its own tables and tests.

#### Module: driver

**Tables:** `drivers`, `vehicles`, `driver_documents`, `driver_presence`, `driver_availability`.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/drivers/me` | Driver | Profile and status |
| PATCH | `/drivers/me` | Driver | Update profile, languages, licence number |
| POST | `/drivers/me/vehicles` | Driver | Add a vehicle (plate, type, capacity) |
| PATCH | `/drivers/me/vehicles/:id` | Driver | Edit vehicle |
| POST | `/drivers/me/documents` | Driver | Link an uploaded file to a document type |
| POST | `/drivers/me/online` | Driver | Go online with GPS position |
| POST | `/drivers/me/offline` | Driver | Go offline |
| POST | `/drivers/me/location` | Driver | Update GPS and heading |
| GET | `/internal/drivers/:id` | Internal | Profile, vehicle, KYC state |
| GET | `/internal/drivers/eligible` | Internal (Matching) | Eligible online drivers near a point |
| POST | `/internal/drivers/:id/lock` | Internal (Matching) | Lock driver for an offer (TTL) |
| DELETE | `/internal/drivers/:id/lock` | Internal (Matching) | Release lock |
| GET | `/admin/drivers` | Admin | List, filter by KYC state |

**Online state rule**
- Going online writes the position to Redis GEO key `drivers:online:<city>` and sets `driver:{id}:status` to `ONLINE` with TTL.
- The Driver App sends a heartbeat every 30 seconds. No heartbeat for 90 seconds means `OFFLINE`.
- A driver can be matched only if: KYC approved, vehicle verified, online, not locked, not on an active trip.

#### Module: agent

**Tables:** `agents`, `agent_territories`, `onboarding_tasks`, `field_visits`, `commissions`, `agent_documents`.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/agents/me` | Agent | Profile, status, rating |
| POST | `/agents/me/online` | Agent | Start work in territory |
| GET | `/agents/me/tasks` | Agent | Assigned onboarding tasks |
| POST | `/agents/me/tasks/:id/accept` | Agent | Accept task |
| POST | `/agents/me/tasks/:id/visit` | Agent | Record field visit (GPS, notes, time) |
| POST | `/agents/me/tasks/:id/submit` | Agent | Open a KYC case for the driver in this task |
| GET | `/agents/me/commissions` | Agent | Commission list |
| POST | `/agents/me/withdrawals` | Agent | Request commission payout (calls Payment and Wallet) |
| GET | `/admin/agents` | Admin | List agents |
| POST | `/admin/agents` | Admin | Create agent account (calls Identity) |
| PATCH | `/admin/agents/:id/status` | Admin | Approve, suspend, or block agent |
| POST | `/admin/agents/:id/territories` | Admin | Assign territory |

**Rules**
- The agent calls Identity to create a driver account when the driver has no account. The driver gets an SMS with a start link.
- Documents go to object storage through `storage-kit`. The task stores file IDs.
- A commission row is created when a KYC case opened by the agent is approved. Payout goes through Payment and Wallet.
- A task cannot be submitted without: driver identity document, licence, vehicle registration, and insurance.

#### Module: kyc

**Tables:** `kyc_cases`, `kyc_documents`, `kyc_reviews`, `kyc_decisions`, `rejection_reasons`.

**Case types:** `DRIVER_IDENTITY`, `DRIVER_LICENSE`, `VEHICLE_REGISTRATION`, `VEHICLE_INSURANCE`, `AGENT_IDENTITY`, `FLEET_ORG`.

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/kyc/cases` | Driver, Agent, Fleet | Open or resubmit a case with document IDs |
| GET | `/kyc/cases/me` | Any owner | Own case status |
| GET | `/admin/kyc/cases` | Admin | Queue with filters (status, type, age) |
| GET | `/admin/kyc/cases/:id` | Admin | Case and files (short-lived signed URLs) |
| POST | `/admin/kyc/cases/:id/approve` | Admin | Approve with notes |
| POST | `/admin/kyc/cases/:id/reject` | Admin | Reject with a reason code |
| POST | `/admin/kyc/cases/:id/request_info` | Admin | Ask for a new document |

**Rules**
- Case states: `SUBMITTED → UNDER_REVIEW → APPROVED | REJECTED | INFO_REQUESTED`.
- Each decision stores the admin ID and time. Decisions are never overwritten.
- Approval of a driver or vehicle case updates the driver state in the same database transaction (this is the main benefit of the merge).
- Approval of `VEHICLE_INSURANCE` creates an expiry reminder job (BullMQ).
- Files are not copied. The service stores file IDs and gets short-lived signed URLs from `storage-kit`.

**Publishes:** `supply.driver_registered`, `supply.driver_online`, `supply.driver_offline`, `supply.kyc_submitted`, `supply.kyc_approved`, `supply.kyc_rejected`, `supply.agent_commission_created`.
**Consumes:** `fleet.org_verified` (org truck KYC trigger), `fleet.driver_attached` (link org to driver).

### 5.6 Fleet Service

**Purpose:** fleet-owner organizations and their view of drivers, trucks, and loads.

**Owns:** `organizations`, `org_members`, `org_invites`, `org_drivers`, `org_trucks`, `org_documents`, `shipment_assignments`, `org_settings`, `org_kpi_daily`.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/fleet/orgs/me` | Fleet Owner | Organization profile |
| PATCH | `/fleet/orgs/me` | Fleet Owner | Edit organization |
| GET | `/fleet/orgs/me/members` | Fleet Owner | Team members |
| POST | `/fleet/orgs/me/members/invite` | Fleet Owner | Invite member |
| GET | `/fleet/orgs/me/overview` | Fleet Owner | Live map data, active trips, today numbers |
| GET | `/fleet/orgs/me/drivers` | Fleet Owner | Drivers in the org |
| GET | `/fleet/orgs/me/trucks` | Fleet Owner | Trucks in the org |
| POST | `/fleet/orgs/me/trucks` | Fleet Owner | Add truck (verified through Supply KYC) |
| POST | `/fleet/orgs/me/assignments` | Fleet Owner | Assign an order to an org driver and truck |
| GET | `/fleet/orgs/me/assignments` | Fleet Owner | Assignment list |
| GET | `/fleet/orgs/me/analytics` | Fleet Owner | Revenue, use, route reports |
| GET | `/admin/orgs` | Admin | All organizations |
| POST | `/admin/orgs/:id/verify` | Admin | Approve organization |

**Rules**
- Every query filters by `orgId` from the token. A fleet owner never sees another org.
- Data comes from Order, Trip, Supply, and Payment internal APIs and is cached as daily KPI rows (`org_kpi_daily`).
- Fleet assignment calls the Order Service: `POST /internal/orders/:id/assign` with driver and truck. If the order is `SEARCHING`, Order offers it to that driver first.

**Consumes:** `order.created`, `order.assigned`, `trip.delivered`, `supply.driver_online`, `supply.driver_offline`, `wallet.credited`.
**Publishes:** `fleet.org_verified`, `fleet.assignment_created`, `fleet.driver_attached`.

### 5.7 Order and Pricing Service

**Purpose:** own the freight order, its lifecycle, and its price.

**Owns order tables:** `orders`, `order_items`, `order_photos`, `order_status_history`, `quotes_snapshot`, `counter_offers`, `outbox_events`.
**Owns pricing tables:** `material_categories`, `materials`, `vehicle_categories`, `rate_cards`, `rate_tiers`, `tax_rules`, `platform_fee_rules`, `surcharges`, `catalog_versions`, `quotes`, `price_audit`.

**Pricing rule (first match to last)**
1. Material category, then exact material.
2. Vehicle category capacity limit (request can use a vehicle only if weight and volume fit).
3. Base rate plus distance band tiers (km bands).
4. Item rate (per kg, per item, or per trip).
5. Quantity tier (small, medium, large).
6. Surcharges: waiting, night or holiday, loading help, steep area.
7. Statutory VAT (15%) and platform fee percentage.
8. Round to the nearest 1 ETB.

**Distance:** from OSRM. If OSRM fails, use straight-line distance times a road factor and mark `estimated: true`.

#### Order endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/orders` | Customer | Create draft order and get a quote in one call |
| GET | `/orders` | Customer | List own orders (filter by status) |
| GET | `/orders/:id` | Owner, Driver on order, Admin | Full order detail |
| PATCH | `/orders/:id` | Customer | Edit while `DRAFT` or `QUOTED`; a new quote is made |
| POST | `/orders/:id/checkout` | Customer | Start payment for the quoted amount |
| POST | `/orders/:id/cancel` | Customer, Admin | Cancel; refund if paid |
| POST | `/orders/:id/confirm-pickup` | Customer | Confirm pickup handover |
| POST | `/orders/:id/confirm-delivery` | Customer | Confirm delivery handover |
| POST | `/orders/:id/counter-offer` | Customer, Driver | Bounded counter-offer (optional) |
| POST | `/orders/:id/retry-match` | Customer | Search again after `NO_DRIVER` |
| GET | `/internal/orders/:id` | Internal | Order lookup |
| GET | `/admin/orders` | Admin | Search all orders |
| GET | `/fleet/orgs/:orgId/orders` | Fleet | Orders assigned to org drivers |

#### Pricing endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/quotes` | Customer, Internal | Calculate a quote (line items, subtotal, tax, fee, total, currency, version) |
| GET | `/quotes/:id` | Owner | Quote snapshot |
| GET | `/pricing/catalog` | Public | Active catalog for the apps |
| GET/POST/PATCH | `/admin/pricing/materials` | Admin | Manage materials |
| GET/POST/PATCH | `/admin/pricing/vehicles` | Admin | Manage vehicle categories |
| GET/POST/PATCH | `/admin/pricing/rates` | Admin | Manage rate cards |
| POST | `/admin/pricing/rates/publish` | Admin | Publish a new catalog version |
| GET | `/admin/pricing/versions` | Admin | Version history |

**Rules**
- Status changes happen only here. Every change writes a row in `order_status_history` (from, to, actor, reason, time).
- The quote snapshot is stored in the order. Payment uses the snapshot amount. A later catalog change does not change an existing order price.
- Order creation saves the quote in the same database transaction as the order. There is no network call and no failure gap.
- Quotes are pure functions of input and catalog version. The full breakdown is always returned.
- Published catalog versions are immutable. A new price means a new version.
- Cancel rules: free cancel before `ASSIGNED`; after `ASSIGNED`, a reason is needed; after pickup, cancel becomes a dispute.

**Consumes:** `payment.succeeded`, `payment.failed`, `payment.refunded`, `matching.offer_accepted`, `matching.offer_exhausted`, `trip.picked_up`, `trip.delivered`, `trip.failed`, `admin.dispute_resolved`.
**Publishes:** `order.created`, `order.matching_requested`, `order.assigned`, `order.picked_up`, `order.delivered`, `order.completed`, `order.cancelled`, `order.refund_requested`, `pricing.catalog_published`.

### 5.8 Matching Service

**Purpose:** find the best available drivers for an order and send offers.

**Owns:** `offers`, `offer_attempts`, `match_runs`, `driver_scores`, `surge_rules`, `match_config`.

**How matching works**
1. Receive `order.matching_requested` with order ID, pickup point, vehicle category, weight, and preferred date.
2. Run `GEOSEARCH` on `drivers:online:<city>` within a start radius (5 km), then grow to 10 km and 20 km.
3. Ask Supply `GET /internal/drivers/eligible` with the candidate IDs. Supply returns the drivers that have KYC approved, a matching vehicle, capacity, and no active trip. Matching also drops locked drivers.
4. Score each driver: distance (40%), rating (20%), completed trips (15%), vehicle fit (15%), idle time (10%). Weights live in `match_config`.
5. Take the top N (default 5). Lock them in Redis (`driver_lock:{id}`, TTL 35 seconds).
6. Create one offer per driver (`PENDING`, `expiresAt` = now + 30 s). Publish `matching.offer_created`.
7. Notification pushes the offer. Realtime Gateway also sends it on `driver:{driverId}`.
8. First accept wins. Accept uses a Redis lock plus a database unique index on one accepted offer per order. Other offers become `CANCELLED`.
9. If all offers expire or are rejected, repeat with the next batch. After 3 batches, publish `matching.offer_exhausted`.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/offers/me` | Driver | Current active offers |
| POST | `/offers/:id/accept` | Driver | Accept offer (idempotent) |
| POST | `/offers/:id/reject` | Driver | Reject offer with reason |
| GET | `/internal/matching/runs/:orderId` | Admin / Internal | Why each driver was chosen or skipped |
| GET | `/admin/matching/config` | Admin | View weights and radius |
| PATCH | `/admin/matching/config` | Admin | Change weights and radius (audited) |
| GET/POST | `/admin/matching/surge` | Admin | View or edit surge rules |

**Consumes:** `order.matching_requested`, `order.cancelled`, `trip.delivered`, `review.created` (updates cached rating).
**Publishes:** `matching.offer_created`, `matching.offer_accepted`, `matching.offer_rejected`, `matching.offer_exhausted`.

### 5.9 Trip and Tracking Service

**Purpose:** run the trip from driver arrival to delivery proof, and hold the rating after the trip.

**Owns:** `trips`, `trip_events`, `trip_locations` (partitioned by day), `trip_proofs`, `trip_confirmations`, `route_snapshots`, `reviews`.

**Trip lifecycle:** `ASSIGNED → DRIVER_EN_ROUTE → ARRIVED_PICKUP → PICKED_UP → IN_TRANSIT → ARRIVED_DROPOFF → DELIVERED`, plus terminal states `CANCELLED` and `FAILED`.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/trips/:id` | Owner, Driver, Admin, Fleet | Trip detail |
| POST | `/trips/:id/arrive-pickup` | Driver | Mark arrival (GPS near pickup) |
| POST | `/trips/:id/pickup` | Driver | Pickup proof: photo IDs, item check, notes |
| POST | `/trips/:id/location` | Driver | Append locations (batch allowed) |
| POST | `/trips/:id/arrive-dropoff` | Driver | Mark arrival at drop-off |
| POST | `/trips/:id/deliver` | Driver | Delivery proof: photo IDs, receiver name, signature photo |
| POST | `/trips/:id/cancel` | Driver, Admin | Cancel with reason |
| GET | `/internal/trips/by-order/:orderId` | Internal | Trip lookup |
| GET | `/admin/trips` | Admin | Active trips for dispatch map |
| GET | `/fleet/orgs/:orgId/trips` | Fleet | Org trips and KPIs |

#### Ratings (review module inside Trip)

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/reviews` | Customer, Driver | Rate a completed trip (1–5 stars, comment, tags) |
| GET | `/reviews/me` | User | Own reviews |
| GET | `/reviews/driver/:id` | Logged users | Driver rating summary |
| POST | `/admin/reviews/:id/flag` | Admin | Hide or flag abuse |
| GET | `/admin/reviews` | Admin | Moderate reviews |

**Rules**
- The Driver App sends location batches every 15–30 seconds. Locations go to Redis GEO for the live map and to a queue for database writes. Raw points are deleted after 90 days.
- Live map data goes through the Realtime Gateway room `order:{orderId}`.
- ETA comes from OSRM along the route; refresh every minute.
- Pickup needs a driver photo proof and a customer confirm (or auto-confirm after 10 minutes with a flag). Delivery needs the same.
- Proof photos are stored through `storage-kit`. The trip stores file IDs.
- One review per side per trip. A review is allowed only for a `COMPLETED` order where the reviewer is a party.

**Consumes:** `order.assigned`, `order.cancelled`.
**Publishes:** `trip.started`, `trip.picked_up`, `trip.delivered`, `trip.cancelled`, `trip.failed`, `review.created`, `rating.updated`.

### 5.10 Payment and Wallet Service

**Purpose:** all money intake through Chapa, refunds, the driver and agent ledger, and withdrawals. Payment and ledger live in one service so money stays correct in one transaction.

**Owns payment tables:** `payments`, `payment_attempts`, `refunds`, `webhook_events`, `idempotency_keys`, `reconciliation_runs`, `outbox_events`.
**Owns wallet tables:** `wallets`, `ledger_accounts`, `ledger_entries`, `ledger_transactions`, `withdrawals`, `withdrawal_methods`, `payout_batches`.

#### Payment endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/payments/checkout` | Customer | Start payment for an order (returns Chapa checkout URL) |
| GET | `/payments/:id` | Owner, Admin | Payment status |
| POST | `/payments/:id/verify` | Customer | Check status with Chapa after redirect |
| POST | `/payments/webhooks/chapa` | Signature | Chapa callback (public route, signature checked) |
| POST | `/payments/:id/refund` | Internal (Order, Admin) | Full or partial refund |
| GET | `/admin/payments` | Admin | List and filter payments |
| GET | `/admin/payments/reconciliation` | Admin | Daily reconciliation report |
| GET | `/internal/payments/by-order/:orderId` | Internal | Payment lookup |

#### Wallet endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/wallet/me` | Driver, Agent | Balance and held amount |
| GET | `/wallet/me/transactions` | Driver, Agent | Ledger list (paged) |
| POST | `/wallet/me/withdrawals` | Driver, Agent | Request withdrawal (amount, method) |
| GET | `/wallet/me/withdrawals` | Driver, Agent | Own withdrawal history |
| POST | `/wallet/me/methods` | Driver, Agent | Add payout method |
| GET | `/admin/wallets` | Admin | Search wallets |
| GET | `/admin/withdrawals` | Admin | Withdrawal queue |
| POST | `/admin/withdrawals/:id/approve` | Admin | Approve (records payout reference) |
| POST | `/admin/withdrawals/:id/reject` | Admin | Reject and release hold |
| POST | `/admin/ledger/adjustment` | Super Admin | Manual adjustment with reason (audited) |
| GET | `/admin/ledger/trial-balance` | Admin | Check debits equal credits |

**Payment rules**
- `tx_ref` = `yc-{orderId}-{random}`, unique per attempt.
- `Idempotency-Key` is required on `/checkout` and `/refund`. The same key returns the first response.
- A payment is `SUCCEEDED` only after the service verifies with Chapa `GET /transaction/verify/:tx_ref` and checks amount and currency against the order quote.
- The webhook handler checks the signature and stores the raw body before processing. Repeated callbacks are ignored by event ID.
- The customer redirect and the webhook can arrive in either order. Both call the same `markSucceeded` logic inside one database transaction.
- No card data touches Yene-Chinet. Card data stays on the Chapa checkout page.

**Money rules**
- On `trip.delivered`, the service reads the payment for that order and, in one transaction, writes balanced ledger entries and updates wallets:
  - Debit: platform clearing account (order total)
  - Credit: platform revenue (platform fee)
  - Credit: tax payable (VAT)
  - Credit: driver wallet (driver earning)
  - Credit: agent wallet (commission, if any)
- Debits equal credits for every transaction. Entries are append-only. Corrections use a reversing entry.
- Wallet balance = sum of posted entries. A cached `balance_santim` is rebuilt nightly from entries.
- Withdrawal holds the amount at request. Approval marks it paid (with the transfer reference). Reject releases the hold. Automatic bank payout is out of scope for release 1.
- All amounts are integers in santim (1 ETB = 100 santim). Never use floats.

**Consumes:** `trip.delivered`, `admin.dispute_resolved`, `supply.kyc_approved` (agent commission record).
**Publishes:** `payment.initiated`, `payment.succeeded`, `payment.failed`, `payment.refunded`, `wallet.credited`, `withdrawal.requested`, `withdrawal.approved`, `withdrawal.paid`, `withdrawal.rejected`.

### 5.11 Notification Service

**Purpose:** send messages on many channels from one place.

**Owns:** `templates`, `template_versions`, `messages`, `deliveries`, `device_tokens`, `preferences`, `suppression_list`.

**Channels:** in-app (stored and sent over WebSocket), push (FCM), SMS (SMS gateway), email.

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/internal/notifications` | Internal | Request a send by template key, user ID, and data |
| POST | `/notifications/devices` | User | Register or refresh an FCM device token |
| GET | `/notifications/me` | User | In-app inbox |
| POST | `/notifications/me/:id/read` | User | Mark read |
| GET | `/admin/notifications/templates` | Admin | List templates |
| PUT | `/admin/notifications/templates/:key` | Admin | Edit template text (with language) |
| POST | `/admin/notifications/broadcast` | Admin | Broadcast to a role, city, or org |
| GET | `/admin/notifications/log` | Admin | Delivery log and failures |

**Template keys (examples):** `otp_code`, `order_created`, `payment_received`, `offer_new`, `driver_assigned`, `trip_started`, `trip_delivered`, `earnings_credited`, `withdrawal_approved`, `kyc_approved`, `kyc_rejected`, `dispute_opened`, `dispute_resolved`.

**Rules**
- Four languages: `en`, `am`, `om`, `ti`. Choice follows user preference, then default `en`.
- Template variables use `{{name}}` placeholders. No code or SQL in templates.
- OTP and money alerts always go to SMS, even when the user turns off other messages.
- Retries: 3 tries with backoff, then dead-letter table and alert.
- The service reads events and never blocks the caller. A crashed Notification Service does not stop an order.

**Consumes:** all `yc.*` topics.
**Publishes:** `notification.sent`, `notification.failed`.

### 5.12 Admin and Trust Service

**Purpose:** the back office for admins, the audit trail, dispute case management, and content moderation.

**Owns:** `admin_profiles`, `audit_logs`, `disputes`, `dispute_evidence`, `dispute_messages`, `dispute_resolutions`, `dispute_reasons`, `dashboard_snapshots`, `export_jobs`, `system_settings`, `feature_flags`.

#### Admin endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/admin/dashboard/summary` | Admin | Counts: active orders, online drivers, today revenue, open disputes |
| GET | `/admin/dispatch/map` | Admin | Online drivers with position and active trips |
| GET | `/admin/users` | Admin | Search users across roles |
| GET | `/admin/audit-logs` | Admin | Filter by actor, action, entity, date |
| POST | `/admin/exports` | Admin | Create a CSV or XLSX export job |
| GET | `/admin/exports/:id` | Admin | Download the finished file |
| GET | `/admin/settings` | Admin | Read settings and feature flags |
| PUT | `/admin/settings` | Super Admin | Change settings (audited) |
| POST | `/admin/broadcast` | Admin | Send a broadcast through Notification |

#### Dispute endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/disputes` | Customer, Driver | Open a dispute (order ID, reason, note, evidence file IDs) |
| GET | `/disputes/me` | Customer, Driver | Own disputes |
| GET | `/disputes/:id` | Owner, Admin | Detail and message thread |
| POST | `/disputes/:id/messages` | Owner, Admin | Add a message or evidence |
| GET | `/admin/disputes` | Admin | Case queue with filters |
| POST | `/admin/disputes/:id/assign` | Admin | Assign to an admin |
| POST | `/admin/disputes/:id/resolve` | Admin | Resolve: `REFUND_CUSTOMER`, `PAY_DRIVER`, `PARTIAL`, `CLOSE` |
| POST | `/admin/disputes/:id/escalate` | Admin | Escalate to Super Admin |

**Rules**
- The Admin and Trust Service does not own domain data. It calls the owning service: Supply for KYC decisions, Order for cancel and assign, Payment and Wallet for refund and withdrawal, Trip for review moderation.
- **Audit rule:** every admin action writes one `audit_logs` row: actor ID, role, action, entity type, entity ID, before and after summary, IP, user agent, time, request ID, reason.
- Audit logs are append-only. No admin can edit or delete them. Only a Super Admin sees all rows.
- The service consumes all domain events and stores a compact copy in the audit log (event ID, topic, type, entity, time). One place shows "what happened".
- Disputes are allowed in `PICKED_UP`, `IN_TRANSIT`, `DELIVERED` (within 48 hours), or `DISPUTED`.
- A resolution contains: decision, refund amount, driver earning adjustment, notes, admin ID, time. The service publishes it. Order, Payment and Wallet, and Trip act on the event.
- Admin dashboard reads from short-lived snapshots to avoid heavy live queries.

**Consumes:** all `yc.*` topics.
**Publishes:** `admin.dispute_opened`, `admin.dispute_resolved`, `admin.action_performed`, `admin.settings_changed`.

---

## 6. Communication Between Services

### 6.1 Sync or async

| Need | Use | Example |
|---|---|---|
| Caller needs the result now | Sync REST | Order asks Supply for driver status |
| Caller must check a rule before acting | Sync REST | Matching asks Supply "is this driver eligible?" |
| A state change must reach many services | Async event | `payment.succeeded` reaches Order, Notification, Admin and Trust |
| Caller must not wait | Async event | Sending a push notification |
| Long or slow work | Queue + worker | Storing location points, expiry reminders, refund reconciliation |

**Sync rules**
- Timeout: 2 seconds for normal calls. Retry GET only, max 2 times, with backoff.
- Circuit breaker for outside providers (Chapa, SMS, OSRM) and for less critical services.
- Degrade when a non-critical call fails. If OSRM is down, use estimated distance. If Fleet analytics is down, the admin dashboard still loads.

**Async rules**
- At-least-once delivery: every consumer is idempotent (store processed `eventId`).
- Use the entity ID as the Kafka partition key (for example `orderId`) so one order's events stay in order.
- Events are facts in the past tense (`order.assigned`), not commands.
- Events carry IDs and small data. Large data (photos, documents) is fetched through APIs.

### 6.2 Event catalog

![Event catalog diagram](images/08-event-catalog.png)

| Topic | Event | Producer | Consumers | Key payload fields |
|---|---|---|---|---|
| `yc.identity.events` | `identity.user.registered` | Identity | Customer, Supply, Notification, Admin and Trust | userId, role, phone (masked), locale |
| | `identity.user.suspended` | Identity | Supply, Order, Notification, Admin and Trust | userId, reason |
| | `identity.roles_changed` | Identity | Admin and Trust, Notification | userId, oldRole, newRole |
| `yc.supply.events` | `supply.driver_registered` | Supply | Fleet, Notification | driverId, agentId |
| | `supply.driver_online` / `supply.driver_offline` | Supply | Fleet, Matching, Admin and Trust | driverId, at, position |
| | `supply.kyc_submitted` | Supply | Notification, Admin and Trust | caseId, type, ownerId |
| | `supply.kyc_approved` | Supply | Identity, Fleet, Payment and Wallet, Notification, Admin and Trust | caseId, type, ownerId, decidedBy |
| | `supply.kyc_rejected` | Supply | Notification, Admin and Trust | caseId, reasonCode |
| | `supply.agent_commission_created` | Supply | Payment and Wallet, Notification | agentId, driverId, amountSantim |
| `yc.fleet.events` | `fleet.org_verified` | Fleet | Supply, Notification, Admin and Trust | orgId |
| | `fleet.assignment_created` | Fleet | Order and Pricing, Notification | orderId, driverId, truckId, orgId |
| `yc.order.events` | `order.created` | Order and Pricing | Notification, Fleet, Admin and Trust | orderId, customerId, totalSantim |
| | `order.matching_requested` | Order and Pricing | Matching | orderId, pickup, vehicleCategory, weightKg |
| | `order.assigned` | Order and Pricing | Trip and Tracking, Fleet, Notification, Admin and Trust | orderId, driverId, tripId |
| | `order.picked_up` | Order and Pricing | Notification, Admin and Trust | orderId, tripId, at |
| | `order.completed` | Order and Pricing | Fleet, Notification, Admin and Trust | orderId, driverId, customerId, totalSantim |
| | `order.cancelled` | Order and Pricing | Matching, Payment and Wallet, Notification, Admin and Trust | orderId, reason, paid, refundNeeded |
| `yc.matching.events` | `matching.offer_created` | Matching | Notification, Realtime Gateway, Admin and Trust | offerId, orderId, driverId, expiresAt |
| | `matching.offer_accepted` | Matching | Order and Pricing, Notification, Admin and Trust | offerId, orderId, driverId |
| | `matching.offer_exhausted` | Matching | Order and Pricing, Notification | orderId, attempts |
| `yc.trip.events` | `trip.started` | Trip and Tracking | Fleet, Notification, Admin and Trust | tripId, orderId, driverId |
| | `trip.picked_up` | Trip and Tracking | Order and Pricing, Notification, Admin and Trust | tripId, orderId, photoIds |
| | `trip.delivered` | Trip and Tracking | Order and Pricing, Payment and Wallet, Matching, Fleet, Notification, Admin and Trust | tripId, orderId, driverId, proofIds |
| | `trip.cancelled` / `trip.failed` | Trip and Tracking | Order and Pricing, Supply, Notification, Admin and Trust | tripId, reason |
| | `review.created` / `rating.updated` | Trip and Tracking | Matching, Admin and Trust | reviewId, tripId, driverId, rating |
| `yc.payment.events` | `payment.succeeded` | Payment and Wallet | Order and Pricing, Notification, Admin and Trust | paymentId, orderId, amountSantim, txRef |
| | `payment.failed` | Payment and Wallet | Order and Pricing, Notification, Admin and Trust | paymentId, orderId, reason |
| | `payment.refunded` | Payment and Wallet | Order and Pricing, Notification, Admin and Trust | paymentId, refundId, amountSantim |
| | `wallet.credited` | Payment and Wallet | Fleet, Notification, Admin and Trust | walletId, userId, amountSantim, ref |
| | `withdrawal.requested` / `withdrawal.paid` | Payment and Wallet | Notification, Admin and Trust | withdrawalId, userId, amountSantim |
| `yc.admin.events` | `admin.dispute_opened` | Admin and Trust | Order and Pricing, Notification, Admin and Trust | disputeId, orderId, openedBy |
| | `admin.dispute_resolved` | Admin and Trust | Order and Pricing, Payment and Wallet, Trip and Tracking, Notification | disputeId, orderId, decision, refundSantim |

### 6.3 Event envelope

Every event uses the same envelope. This makes logging, tracing, and replay simple.

```json
{
  "eventId": "0190f2c4-8f7b-7c2e-9a10-6d1f2b3c4d5e",
  "eventType": "payment.succeeded",
  "occurredAt": "2027-03-10T09:15:22.114Z",
  "producer": "payment-service",
  "aggregateId": "pay_8f2c1a",
  "aggregateType": "payment",
  "correlationId": "req_4b1e9c",
  "causationId": "0190f2c4-...",
  "schemaVersion": 1,
  "payload": {
    "paymentId": "pay_8f2c1a",
    "orderId": "ord_55e1",
    "amountSantim": 1850000,
    "currency": "ETB",
    "txRef": "yc-ord_55e1-9f3a2"
  }
}
```

### 6.4 Reliability patterns (all services)

| Pattern | Problem it solves | How to apply |
|---|---|---|
| Transactional outbox | Event lost when the DB commit fails | Write the event to `outbox_events` in the same DB transaction. A relay worker publishes it and marks it sent. |
| Idempotent consumer | The same event arrives twice | Store `eventId` in `processed_events` (unique). Skip if present. |
| Idempotency key | User clicks "Pay" twice | Client sends `Idempotency-Key`. Service stores the key and first response. |
| Retry with backoff | Short network failure | Retry 3 times (1 s, 4 s, 16 s), then dead-letter. |
| Dead-letter topic | Poison message | `yc.<domain>.dlq`. Admin alert. Replay tool for support. |
| Distributed lock | Two drivers accept at the same time | Redis lock with expiry plus DB unique constraint on one accepted offer per order. |
| Saga (orchestrated) | Order flow spans many services | Order and Pricing runs the order saga and reacts to events. No DB transaction stays open across services. |
| Compensation | A later step fails | Reverse the earlier step: refund payment, release driver lock, cancel offers. |

Because Payment and Wallet are one service, payment success, ledger entries, and wallet balance commit in one local transaction. This removes the most common cause of money mismatch.

### 6.5 Main flow: order to payout (saga)

![Order saga sequence diagram](images/05-order-saga-sequence.png)

| Step | Action | Actor | Compensation if a later step fails |
|---|---|---|---|
| 1 | Create order and price it | Order and Pricing (local) | Draft expires after 24 h |
| 2 | Start payment | Order → Payment and Wallet | Expire unpaid order after 30 minutes |
| 3 | Payment confirmed | Chapa → Payment and Wallet → event | Refund if the order is cancelled before a driver is assigned |
| 4 | Start matching | Order → event → Matching | Cancel open offers |
| 5 | Driver accepts | Matching → event → Order | Driver cancel before pickup puts the order back to `SEARCHING` |
| 6 | Trip starts | Order → event → Trip | — |
| 7 | Pickup and delivery proof | Trip → events → Order | — |
| 8 | Customer confirms | Order | Dispute if the customer rejects the handover |
| 9 | Credit driver wallet | Payment and Wallet on `trip.delivered` (local ledger transaction) | Hold credit if a dispute opens within 48 hours; reverse on refund |
| 10 | Complete and notify | Order and Pricing + Notification | — |

### 6.6 Main flow: payment and refund

![Payment flow sequence diagram](images/07-payment-flow.png)

### 6.7 Main flow: matching and live tracking

1. Order and Pricing publishes `order.matching_requested`.
2. Matching Service reads online drivers from Redis GEO and asks Supply which ones are eligible.
3. Matching scores the drivers and creates offers. Notification sends push. Realtime Gateway sends the offer on `driver:{driverId}`.
4. Driver accepts. Matching locks the order, cancels other offers, and publishes `matching.offer_accepted`.
5. Order moves to `ASSIGNED` and publishes `order.assigned`. Trip creates the trip.
6. Driver App sends location batches to Trip. Trip pushes location through Realtime Gateway to `order:{orderId}` and `dispatch`.
7. Customer App shows the truck on the map with ETA.

---

## 7. Data Design

### 7.1 Data ownership

Each business service has its own PostgreSQL database and its own database user. No cross-database joins. This is the main rule of the design.

![Data ownership diagram](images/04-data-ownership.png)

| Service | Database | Main tables |
|---|---|---|
| Identity | `identity_db` | `accounts`, `credentials`, `otp_codes`, `sessions`, `roles`, `user_roles`, `login_attempts` |
| Customer | `customer_db` | `customers`, `addresses`, `contacts`, `preferences` |
| Supply | `supply_db` | `drivers`, `vehicles`, `driver_documents`, `driver_presence`, `agents`, `agent_territories`, `onboarding_tasks`, `field_visits`, `commissions`, `kyc_cases`, `kyc_documents`, `kyc_decisions`, `rejection_reasons` |
| Fleet | `fleet_db` | `organizations`, `org_members`, `org_drivers`, `org_trucks`, `shipment_assignments`, `org_kpi_daily` |
| Order and Pricing | `order_db` | `orders`, `order_items`, `order_photos`, `quotes_snapshot`, `order_status_history`, `materials`, `vehicle_categories`, `rate_cards`, `rate_tiers`, `tax_rules`, `catalog_versions`, `quotes`, `outbox_events` |
| Matching | `matching_db` | `offers`, `offer_attempts`, `match_runs`, `surge_rules`, `match_config` |
| Trip and Tracking | `trip_db` | `trips`, `trip_events`, `trip_locations`, `trip_proofs`, `trip_confirmations`, `reviews` |
| Payment and Wallet | `payment_db` | `payments`, `payment_attempts`, `refunds`, `webhook_events`, `idempotency_keys`, `wallets`, `ledger_accounts`, `ledger_entries`, `ledger_transactions`, `withdrawals`, `outbox_events` |
| Notification | `notification_db` | `templates`, `messages`, `deliveries`, `device_tokens`, `preferences` |
| Admin and Trust | `admin_db` | `admin_profiles`, `audit_logs`, `disputes`, `dispute_evidence`, `dispute_messages`, `dispute_resolutions`, `dashboard_snapshots`, `export_jobs`, `system_settings`, `feature_flags` |

**Files:** KYC documents and proof photos live in private MinIO/S3 buckets. Supply owns KYC file metadata. Trip owns proof photo metadata. `storage-kit` handles pre-signed URLs and checks.

**Redis:** shared infrastructure for cache, geo search, locks, and socket rooms. It is not the owner of business data. If Redis is lost, data is rebuilt from Postgres.

### 7.2 Order status machine

Order and Pricing is the only writer of the order status. The diagram is the complete state machine.

![Order lifecycle diagram](images/06-order-lifecycle.png)

Allowed status values: `DRAFT`, `QUOTED`, `AWAITING_PAYMENT`, `SEARCHING`, `NO_DRIVER`, `ASSIGNED`, `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `COMPLETED`, `DISPUTED`, `REFUND_PENDING`, `REFUNDED`, `CANCELLED`.

Every transition has a rule: who may trigger it, from which state, and what event it produces. A developer implements this as one transition table in `order-state.machine.ts`.

### 7.3 Consistency rules

- **No distributed transactions.** A saga with compensations replaces them.
- **Money is local.** Payment, refund, ledger entry, and wallet balance commit in one database transaction inside Payment and Wallet.
- **Snapshot cross-service data at the moment of use.** An order keeps the quote amount. A trip keeps the order points. A payment keeps the amount it charged.
- **The owning service wins.** If data differs between services, the owner is correct.
- **Money is always integer santim.** Use a money helper library. Never use floats.
- **No soft delete for money records.** Use status columns and reversing entries.
- **Audit every admin action** in the owning service, plus a copy in the Admin and Trust audit log.

---

## 8. API Design

### 8.1 Conventions

| Topic | Rule |
|---|---|
| Base path | `/api/v1/<module>` through the gateway |
| Format | JSON only, UTF-8. `camelCase` in JSON, `snake_case` in SQL |
| Auth | `Authorization: Bearer <access token>` |
| Trace | `X-Request-Id` returned in the response; `X-Correlation-Id` flows to logs |
| Idempotency | `Idempotency-Key: <uuid>` on POST that creates money or state |
| Pagination | `?page=1&limit=20`, response has `meta { page, limit, total }` |
| Filtering | Simple query params (`status`, `from`, `to`, `q`) |
| Date and time | ISO 8601 UTC (`2027-03-10T09:15:22.114Z`) |
| Money | Integer santim plus `currency: "ETB"` |
| Versioning | URL version `/v1`. Breaking changes need `/v2`. Events have `schemaVersion`. |
| Docs | OpenAPI 3.1 file per service in `services/<name>/openapi.yaml` |

**Error format**

```json
{
  "error": {
    "code": "OFFER_ALREADY_TAKEN",
    "message": "This offer was accepted by another driver.",
    "details": { "offerId": "off_123" },
    "requestId": "req_4b1e9c"
  }
}
```

**Status codes:** `200` OK, `201` Created, `400` Validation, `401` Not logged in, `403` Not allowed, `404` Not found, `409` Conflict (state or idempotency), `422` Business rule error, `429` Rate limited, `500` Server error.

### 8.2 Gateway route table

| Path prefix | Service | Public routes |
|---|---|---|
| `/api/v1/auth/*` | Identity | register, otp, login, refresh |
| `/api/v1/customers/*` | Customer | none |
| `/api/v1/drivers/*`, `/api/v1/agents/*`, `/api/v1/kyc/*` | Supply | none |
| `/api/v1/fleet/*` | Fleet | none |
| `/api/v1/orders/*`, `/api/v1/quotes/*`, `/api/v1/pricing/catalog` | Order and Pricing | catalog |
| `/api/v1/offers/*` | Matching | none |
| `/api/v1/trips/*`, `/api/v1/reviews/*` | Trip and Tracking | none |
| `/api/v1/payments/*`, `/api/v1/wallet/*` | Payment and Wallet | `POST /payments/webhooks/chapa` (signature) |
| `/api/v1/notifications/*` | Notification | none |
| `/api/v1/disputes/*`, `/api/v1/admin/*` | Admin and Trust (and owning services for admin sub-paths) | none |

Internal routes (`/internal/*`) are not exposed at the gateway. They are reachable only inside the cluster and need a service token. Admin paths for other services go through `/api/v1/admin/<resource>` and the gateway routes them to the owning service (for example, `/api/v1/admin/kyc/*` goes to Supply, `/api/v1/admin/withdrawals/*` goes to Payment and Wallet).

### 8.3 Realtime event names

| Direction | Event | Payload |
|---|---|---|
| Server → Driver | `offer.new` | offerId, orderId, pickup, dropoff, distanceKm, priceSantim, expiresAt |
| Server → Driver | `offer.cancelled` | offerId, reason |
| Server → Driver | `trip.assigned` | tripId, orderId, pickup, dropoff |
| Server → Customer | `order.status` | orderId, status, at |
| Server → Customer/Admin | `trip.location` | tripId, lat, lng, heading, speedKmh, etaMinutes |
| Server → Admin | `dispatch.driver` | driverId, lat, lng, online, tripId |
| Server → User | `notification.new` | messageId, templateKey, title, body |
| Client → Server | `subscribe.order` | orderId (checked against token) |

---

## 9. Security

![Security diagram](images/10-security.png)

### 9.1 Authentication and authorization

| Control | Design |
|---|---|
| Login methods | Phone + OTP, phone + password, Google OAuth |
| Access token | JWT, RS256, 15 minutes. Header carries `sub`, `role`, `orgId`, `jti` |
| Refresh token | Opaque random 256-bit, hashed in DB, 30 days, rotated on use, reuse detection revokes the family |
| Token check | API Gateway verifies signature and expiry, then passes `X-User-*` headers |
| Service calls | Services accept only requests with a valid internal service token (short-lived JWT, audience = target service) or mTLS |
| Roles | `CUSTOMER`, `DRIVER`, `AGENT`, `FLEET_OWNER`, `ADMIN`, `SUPER_ADMIN` |
| Permission checks | Service guard checks role AND ownership (for example `order.customer_id == token.sub`) |
| Org scope | Fleet queries always filter by `orgId` from the token |
| Admin actions | Sensitive actions need a reason and are written to the audit log |

### 9.2 OWASP Top 10 (2021) mapping

| OWASP risk | Control in Yene-Chinet |
|---|---|
| A01 Broken Access Control | Ownership checks in every service; org scoping; deny by default; gateway blocks `/internal/*` |
| A02 Cryptographic Failures | TLS everywhere; mTLS or signed tokens inside; Argon2id for passwords; AES-256 for KYC fields at rest; no card data stored |
| A03 Injection | Prisma parameterized queries; DTO validation; no raw SQL with user input |
| A04 Insecure Design | Threat modeling per service; state machines; rate limits; bounded counter-offers |
| A05 Security Misconfiguration | Hardened images, no root user, no default passwords, secrets from Vault, CORS allow-list |
| A06 Vulnerable Components | `npm audit`, Dependabot, image scan (Trivy), pinned versions |
| A07 Auth Failures | OTP limits, lockout, short access tokens, refresh rotation, MFA for admins (phase 2) |
| A08 Data Integrity Failures | Signed webhooks and image digests; signed releases; audit log integrity |
| A09 Logging and Monitoring | Structured logs with correlation ID; audit log; alerts; PII masked |
| A10 SSRF | Media and Map clients call only allow-listed hosts; no user-supplied URL fetch |

### 9.3 Payment safety

- Check the Chapa webhook signature with constant-time comparison.
- Verify amount and currency before marking success.
- Use `tx_ref` idempotency. One order payment can succeed once.
- Keep the raw webhook body. Support can replay a failed event.
- Daily reconciliation: compare Chapa settlements with `payments` and `ledger_entries`.
- **Because Payment and Wallet are one service:** one developer owns it. Only two people have deploy rights. Ledger tests run on every pull request.

### 9.4 Consolidated-service risk controls

A consolidated service has a larger blast radius. Each consolidated service applies these controls:

| Control | How |
|---|---|
| Module boundaries | One folder per module. A module may call another module only through its public service interface, never by reading its tables directly. |
| Separate tables | Each module has its own tables inside the shared database. |
| Separate test suites | Each module has unit tests. Module-to-module flows have integration tests. |
| Failure isolation | A failure in one module must not block a critical path of another. Example: KYC errors do not stop driver presence in Redis. |
| One code owner | A named owner and a backup for each consolidated service. |
| Split-ready | Module code is in one folder with its own tables and events, so it can move to a new service later. |

### 9.5 Privacy

- Collect only the data needed. Phone numbers stored encrypted with a hash column for search.
- KYC documents are private. Access is logged and gives short-lived URLs.
- Logs mask phone numbers, emails, tokens, and card references.
- Users can request data export and deletion. Deletion keeps money and audit records as required by law, and removes personal details.

---

## 10. Deployment and Operations

![Deployment diagram](images/09-deployment.png)

### 10.1 Environments

| Environment | Purpose | Data | How |
|---|---|---|---|
| Local | Daily development | Fake seed data | Docker Compose on each laptop |
| Staging | Integration and demo | Anonymized test data | Small Kubernetes cluster or Compose on a VM |
| Production | Real users | Real data | Kubernetes cluster with backups |

**Docker Compose local stack:** one PostgreSQL server with 10 databases, Redis, Redpanda (Kafka API), MinIO, Mailpit (email), OSRM demo server, and the services.

### 10.2 Kubernetes layout

| Item | Setting |
|---|---|
| Namespaces | `ingress`, `app`, `observability` |
| Service deployment | 2+ replicas per service, readiness and liveness probes, resource requests and limits |
| Autoscaling | HPA on CPU (70%) and Kafka lag for Matching, Trip, Notification, Payment |
| Database access | Each service has its own DB user and secret |
| Migrations | A Kubernetes Job runs `prisma migrate deploy` before the new version rolls out |
| Rollout | Rolling update, max unavailable 0, readiness gate |
| Ingress | TLS with cert-manager, one host for API, one for web apps |
| Config | ConfigMaps for non-secret values; Vault or Sealed Secrets for secrets |
| Network | NetworkPolicy allows only gateway → services, services → their allowed peers, and all services → Kafka, Redis, and their own DB |

### 10.3 Observability

| Signal | Tool | Rule |
|---|---|---|
| Traces | OpenTelemetry + Jaeger | Propagate `traceparent` and `X-Correlation-Id`; one trace for the whole saga path |
| Metrics | Prometheus + Grafana | Request rate, error rate, latency p95, Kafka lag, outbox age, queue depth |
| Logs | Loki | JSON logs with service, module, level, request ID, user ID (hashed) |
| Alerts | Alertmanager | Payment webhook failures, outbox backlog, DLQ messages, high no-driver rate, service down |
| Health | `/health/live` and `/health/ready` | Readiness checks DB, Redis, and Kafka |

### 10.4 Backup and recovery

- PostgreSQL: daily full backup plus point-in-time recovery. Keep 30 days.
- Restore test once per month.
- Kafka: 7-day retention for topics needed for replay. Critical events are also in the outbox table and the audit log.
- Object storage: versioning on for KYC and proof buckets.
- Targets: RPO 15 minutes, RTO 4 hours for the first release.

---

## 11. Testing Strategy

| Level | What it covers | Tool | When |
|---|---|---|---|
| Unit | Domain rules, state machines, price calculation, money math, module logic | Jest | Every pull request |
| Contract | API schemas and event payload schemas between services | Pact or schema validation tests | Every pull request |
| Integration | Service + real Postgres + real Kafka + Redis | Testcontainers | Every pull request |
| End-to-end | Order → pay → match → trip → payout across services | Playwright (web), Flutter integration tests, API runner | Merge to main, nightly |
| Load | Matching, location ingest, payment callback burst | k6 | Before release |
| Security | Auth bypass, IDOR, webhook forgery, injection, rate limit | OWASP ZAP + manual checklist | Before release |
| UAT | Real customer, driver, agent, admin tasks | Scripted sessions with users | Final phase |

**Key acceptance scenarios to automate first**
1. Customer creates an order and receives a price breakdown that adds up.
2. Duplicate checkout with the same idempotency key creates one payment.
3. Forged Chapa webhook is rejected. Real callback with wrong amount is rejected.
4. Two drivers accept the same offer at the same time: exactly one wins.
5. Driver goes offline during matching: no offer is sent.
6. Trip delivery credits the driver wallet once, even when `trip.delivered` arrives twice. Ledger debits equal credits.
7. Dispute with refund reverses the driver credit correctly.
8. Agent submits a KYC case. Approval makes the driver eligible for matching in the same flow.
9. Fleet owner of Org A cannot read Org B data.
10. Admin cannot delete an audit log row.
11. Notification is stopped: order flow still completes.

---

## 12. Implementation Plan

### 12.1 Repository structure (monorepo)

```text
yene-chinet/
  apps/
    customer-app/        # Flutter
    driver-app/          # Flutter
    agent-app/           # Flutter
    admin-web/           # React + Vite
    fleet-web/           # React + Vite
  services/
    api-gateway/
    realtime-gateway/
    identity-service/
    customer-service/
    supply-service/      # modules: driver, agent, kyc
    fleet-service/
    order-service/       # modules: order, pricing
    matching-service/
    trip-service/        # modules: trip, tracking, review
    payment-service/     # modules: payment, wallet
    notification-service/
    admin-service/       # modules: back-office, dispute, audit
  packages/
    events/              # event names, schemas, envelope types
    contracts/           # shared DTO types and generated API clients
    auth-kit/            # JWT guard, role decorators, service token
    kafka-kit/           # producer, consumer, outbox relay, DLQ
    storage-kit/         # pre-signed upload and download, file checks
    observability/       # logger, trace, metrics helpers
    config/              # env schema and validation
  infra/
    docker/              # Dockerfiles, compose, init scripts
    k8s/                 # manifests or Helm charts
    monitoring/          # Grafana dashboards, alert rules
  docs/
    microservices/       # this document, diagrams, images
  .github/workflows/     # CI pipelines
```

### 12.2 Standard service layout

```text
services/<name>/
  src/
    main.ts
    app.module.ts
    modules/<module>/        # controller, service, repository, dto
      modules/<submodule>/   # submodules inside a consolidated service
    events/producers/        # publish events via outbox
    events/consumers/        # idempotent handlers
    internal/                # /internal endpoints (service token only)
    health/
  prisma/
    schema.prisma
    migrations/
  test/
    unit/ integration/ contract/
  openapi.yaml
  Dockerfile
  .env.example
```

### 12.3 Roadmap

The dates are an example plan for a 16-week second semester.

![Roadmap diagram](images/11-roadmap.png)

| Phase | Weeks | Services | Exit check |
|---|---|---|---|
| 0. Foundation | 1–4 | Repo, CI, Compose, API Gateway, Identity, shared packages | A user can register, log in, and refresh a token through the gateway |
| 1. Core order flow | 5–8 | Order and Pricing, Payment and Wallet | Customer pays for an order; payment verified; refund works; ledger balances |
| 2. Supply and tracking | 7–12 | Customer, Supply, Matching, Trip and Tracking, Notification, Realtime Gateway | Full flow: order → match → accept → live map → proof → delivered → wallet |
| 3. Operations | 11–14 | Fleet, Admin and Trust | Admin approves KYC and solves a dispute; fleet portal shows analytics |
| 4. Hardening | 13–16 | All | E2E suite green, load targets met, security checklist done, UAT passed |

### 12.4 Team split (suggestion for five members)

| Member | Owns | Backup |
|---|---|---|
| Member 1 | API Gateway, Identity, Fleet | Member 2 |
| Member 2 | Customer, Supply (driver, agent, KYC modules) | Member 1 |
| Member 3 | Order and Pricing, Matching | Member 4 |
| Member 4 | Payment and Wallet, Admin and Trust | Member 3 |
| Member 5 | Trip and Tracking, Notification, Realtime Gateway, shared packages (`storage-kit`, events) | Member 2 |

### 12.5 Definition of done for each service

A service is done when:
1. It has an OpenAPI file and event schemas in `packages/events`.
2. Its database is only its own, with migrations.
3. Each module has unit tests. Logic coverage is at least 80%.
4. Its container image is built in CI and scanned.
5. Health endpoints work.
6. Logs are JSON with a trace ID and masked PII.
7. It has a short README with run steps and environment variables.
8. Its events use the outbox. Its consumers are idempotent.
9. It has one contract test with each service it calls or listens to.

### 12.6 Non-functional requirements mapped to the design

| Requirement | Design answer |
|---|---|
| Performance: API p95 under 500 ms (normal reads) | Gateway cache, indexes, pagination, read snapshots |
| Scale: matching burst of 500 orders per minute | Kafka partition by orderId, horizontal Matching pods, Redis GEO |
| Availability: order flow survives Notification outage | Async events with retry and DLQ |
| Money correctness | Payment and Wallet in one service and one database transaction; append-only ledger; daily reconciliation |
| Security: OWASP Top 10 controls | Section 9.2 |
| Auditability | Append-only audit log, append-only ledger, outbox history |
| Localization: English, Amharic, Oromo, Tigrinya | Notification templates and client locale; preference in Identity and Customer |
| Maintainability | Consistent service template, shared kits, contract tests, one owner per service |

---

## 13. Risks, Limitations, and Future Work

| Risk or limit | Effect | Response |
|---|---|---|
| Consolidated services grow too big | Slower changes, larger blast radius | Module boundaries, one owner, test suites, split signals in Section 2.6 |
| Very small team with 12 deployables | Delivery pressure | Shared service template and kits; build in phases; run only needed services for a demo |
| Kafka operations cost | Local setup can be hard | Redpanda in Compose; one broker for dev; managed Kafka in production |
| Event debugging is harder than function calls | Bugs take longer to find | Correlation IDs, outbox view in admin, trace view, DLQ replay tool |
| Chapa is the only provider | No payment if Chapa is down | Clear error; retry payment; second provider is future work |
| Manual withdrawal payout | Slower payouts | Admin approval queue with reference recording; automatic payout is future work |
| Single city data | Wrong for other cities | Pricing catalog and matching config are per city |
| Full escrow not implemented | Money is not held by a legal escrow party | Credit on delivery, reverse on dispute; state this in the report |
| Location volume growth | DB grows fast | Batch writes, partitioning, 90-day raw retention |
| No central file scanning service | Weaker central file policy | `storage-kit` checks, private buckets, per-service access checks; add a scanner job or a Media Service later |
| Provider outage (SMS, OSRM, FCM) | Lost OTP, ETA, or push | Fallback: estimated distance, retry queue, in-app inbox |

**Future work:** Telebirr and other payment providers, automatic payouts, a separate reporting service, multi-city support, driver document OCR, MFA for admins, and a public API for business customers.

---

## 14. Diagram Index

| # | Diagram | File |
|---|---|---|
| 1 | System context | `images/01-system-context.png` |
| 2 | High-level architecture | `images/02-high-level-architecture.png` |
| 3 | Service map | `images/03-service-map.png` |
| 4 | Data ownership | `images/04-data-ownership.png` |
| 5 | Order saga sequence | `images/05-order-saga-sequence.png` |
| 6 | Order lifecycle | `images/06-order-lifecycle.png` |
| 7 | Payment flow | `images/07-payment-flow.png` |
| 8 | Event catalog | `images/08-event-catalog.png` |
| 9 | Deployment | `images/09-deployment.png` |
| 10 | Security | `images/10-security.png` |
| 11 | Roadmap | `images/11-roadmap.png` |

Each diagram has a Mermaid source file in `docs/microservices/diagrams/*.mmd`. To change a diagram, edit the source and render it again.

## 15. References

1. Yene-Chinet Project Proposal, Addis Ababa Science and Technology University, December 2026.
2. OWASP Top 10, 2021. https://owasp.org/Top10/
3. Microservices patterns: database per service, saga, transactional outbox, idempotent consumer. Chris Richardson, microservices.io.
4. Chapa API documentation (payment initialize, verify, refund, webhooks).
5. OpenTelemetry documentation. https://opentelemetry.io/docs/
