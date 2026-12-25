# order-service — Order and Pricing Service

Owns the freight order, its lifecycle and its price (design 5.7). Port **3050**, database **order_db**.
Modules: `src/modules/order` and `src/modules/pricing`.

## Run

```bash
# from the monorepo root, once
pnpm install && pnpm run build:packages
# this service
cd services/order-service
cp .env.example .env            # fill DATABASE_URL, JWT_PUBLIC_KEY_FILE, ...
npx prisma generate
npx prisma migrate deploy       # applies prisma/migrations
npm run build && npm start      # or: npm run dev
npm test                        # unit tests (no DB needed)
```

In Docker Compose the service starts with `docker compose up order-service`. The image installs
Chromium for the contract PDF and runs `prisma migrate deploy` before starting.

## Endpoints

See `openapi.yaml` (43 paths). Summary:

| Area | Paths |
|---|---|
| Orders (customer) | `POST /orders` (Idempotency-Key), `GET /orders`, `GET /orders/:id`, `PATCH /orders/:id`, `POST /orders/:id/checkout` (Idempotency-Key), `/cancel`, `/confirm-pickup`, `/confirm-delivery`, `/counter-offer`, `/retry-match` |
| Orders (old features kept) | `GET /orders/active-count`, `GET /orders/:id/track`, `GET /orders/:id/contract`, `POST /orders/photos/upload-url` |
| Pricing | `POST /quotes`, `GET /quotes/:id`, `GET /pricing/catalog` (public) |
| Admin | `GET /admin/orders`, `GET /admin/orders/:id`, `POST /admin/orders/:id/cancel`, `/admin/pricing/*` (catalog, vehicles, units, materials, rates, rates/publish, trip-rules, preview, versions, audit, market-performance) |
| Fleet | `GET /fleet/orgs/:orgId/orders` (token orgId must match) |
| Internal | `GET /internal/orders/:id`, `GET /internal/orders`, `GET /internal/orders/stats`, `POST /internal/orders/:id/assign`, `POST /internal/orders/:id/cancel` |

## Order status machine

`src/modules/order/order-state.machine.ts` holds the single transition table: from, to, allowed
actors, trigger, and the events produced. It covers every edge of the design diagram
(`docs/microservices/diagrams/06-order-lifecycle.mmd`). It also has the edges implied by the
written rules:

- Cancel after payment: `SEARCHING/ASSIGNED → REFUND_PENDING`; `DRAFT/QUOTED → CANCELLED`.
- `PICKED_UP → DISPUTED` (design 5.12 allows disputes in PICKED_UP).
- `PICKED_UP → DELIVERED`, used if delivery arrives before the in-transit step.

All status writes go through `OrderTransitions.apply`. Inside the caller's transaction it:

1. Validates the move against the table.
2. Updates the row with an optimistic state check.
3. Writes `order_status_history`.
4. Writes the declared events to `outbox_events`.

### Saga reactions (`order-saga.service.ts`)

| Event | Effect |
|---|---|
| payment.succeeded | AWAITING_PAYMENT → SEARCHING, publish `order.matching_requested`. On a CANCELLED order it publishes `order.cancelled{refundNeeded:true}` instead (late payment is refunded). |
| payment.failed | Stays AWAITING_PAYMENT (history note) |
| payment.refunded | REFUND_PENDING → REFUNDED |
| matching.offer_accepted | SEARCHING → ASSIGNED, generates the **tripId** and publishes `order.assigned` |
| matching.offer_exhausted | SEARCHING → NO_DRIVER |
| trip.picked_up | ASSIGNED → PICKED_UP → IN_TRANSIT, `order.picked_up` |
| trip.delivered | → DELIVERED, `order.delivered`, schedules completion at +48 h, regenerates the contract |
| trip.cancelled / trip.failed before pickup | ASSIGNED → SEARCHING (re-match, `order.matching_requested`) |
| trip.failed after pickup | → DISPUTED (admin decides) |
| admin.dispute_opened | ASSIGNED / PICKED_UP / IN_TRANSIT / DELIVERED → DISPUTED |
| admin.dispute_resolved | REFUND_CUSTOMER / PARTIAL → REFUND_PENDING (`order.refund_requested`); PAY_DRIVER / CLOSE → COMPLETED (`order.completed`) |

**Timers.** These run on BullMQ queue `order.timeouts`, with a DB sweep every 5 minutes as a
backstop:

- Quote expires after 24 h.
- Unpaid order is cancelled after 30 min.
- DELIVERED becomes COMPLETED after the 48 h dispute window.
- Scheduled shipments get a T-24 h reminder.

**Checkout.** The service calls payment-service `POST /internal/payments/checkout` and forwards
an Idempotency-Key derived from the client's key.

**Confirmations.** Customer pickup and delivery confirmations are forwarded to trip-service
`POST /internal/trips/:tripId/confirmations`. Trip publishes `trip.picked_up` / `trip.delivered`
once it has both the driver's proof and the customer's confirmation.

## Pricing

- **Engine.** `src/modules/pricing/engine/*` is a port of the old engine with the same
  behaviour: 4-step rate inheritance, quantity tiers, capacity check, minimum fare, services,
  road adjustments, seasonal rate and discount. Changes from the old engine:
  - Integer santim everywhere, with percentages in basis points.
  - The total is rounded to the nearest 1 ETB (design rule 8). The difference is returned as
    `roundingSantim`, so `subtotal + vat + platformFee + rounding = total`.
- **Internal snapshot.** `GET /internal/orders/:id` folds `roundingSantim` into
  `quote.platformFeeSantim`, so other services can rely on `subtotal + vat + platformFee = total`
  (the payment ledger split uses this).
- **Legacy formula.** With no catalog items, the old weight/volume formula (`legacy: true`)
  is used, as the old `/shipments/estimate-price` and item-less shipment create did.
- **Distance.** Comes from OSRM (2 s timeout, simple circuit breaker). The fallback is
  straight-line × 1.3 with `distanceEstimated: true`.
- **Draft vs published.** The tables are the admin's **working draft**. Publishing freezes the
  draft into `catalog_versions.snapshot`. Customer quotes always use the latest **published**
  snapshot, and published versions are immutable (design 5.7). `POST /admin/pricing/preview`
  prices against the draft.
- **Seed.** On first start with an empty catalog (`SEED_PRICING=true`), the old `prisma/seed.ts`
  catalog is seeded and published as version 1: 4 vehicles, 6 units, 31 materials, 26 rates,
  VAT 15%, platform fee 5%, fragile 300 ETB, liftgate 250 ETB.

### Old model → new table mapping

| Old Prisma model | New table (model) | Notes |
|---|---|---|
| FreightRequest | `orders` (Order) | Pickup/dropoff Location rows are embedded as snapshot columns. Money is santim. Status is the design machine. |
| FreightRequestItem | `order_items` | `appliedRateSantim`, `lineTotalSantim` |
| ShipmentPhoto | `order_photos` | storage-kit `fileKey`; old absolute URLs kept in `url` |
| ContractPdf / contractPdfUrl | `orders.contract_key` | PDF in bucket `yc-orders`, served by signed URL |
| (FreightRequest price fields, breakdown Json) | `quotes_snapshot` | The current snapshot has `is_current = true` |
| — (removed in old migration `remove_counter_offer`) | `counter_offers` | Minimal bounded counter-offer (design optional) |
| VehicleCategory | `vehicle_categories` | `baseFareSantim`, `minimumFareSantim`, `perKmRateSantim` |
| Unit | `units` | unchanged |
| MaterialCategory | `material_categories` | Two-level tree (category → sub-category) |
| MaterialCategoryUnit | `materials` | The "exact material": category + unit with kg/m3 conversion |
| ItemRate | `rate_cards` | `rateSantim` |
| ItemRateTier | `rate_tiers` | `rateSantim` |
| TripRule `vatRate` | `tax_rules` (code `VAT`) | `rateBps` |
| TripRule `platformFeeRate` | `platform_fee_rules` (code `DEFAULT`) | `rateBps` |
| TripRule `serviceFees`, `roadAdjustments`, `seasonalRate`, `returnDistanceChargeable` | `surcharges` (kind SERVICE / ROAD / SEASONAL / FLAG) | `amountSantim` / `rateBps` |
| PricingVersion | `catalog_versions` | Statuses DRAFT / PUBLISHED / ARCHIVED. Frozen `snapshot` Json. |
| CatalogAudit | `price_audit` | unchanged |
| — | `quotes` | Every computed quote |

### Old status → new status (data migration note)

| Old | New |
|---|---|
| pending, scheduled | QUOTED |
| matching | SEARCHING |
| matching_failed | NO_DRIVER |
| driver_assigned | ASSIGNED |
| in_transit | IN_TRANSIT |
| delivered | DELIVERED |
| cancelled | CANCELLED |

When migrating data, convert ETB floats to santim once with `etbToSantim` from `@yc/contracts`.
Old `delivered` rows with `customerConfirmedAt` and no open dispute can be set to COMPLETED.

## Events

**Publishes** (outbox, topic `yc.order.events`):

- `order.created`
- `order.matching_requested`
- `order.assigned`
- `order.picked_up`
- `order.delivered`
- `order.completed`
- `order.cancelled`
- `order.refund_requested`
- `pricing.catalog_published`

**Consumes** (group `order-service`):

- From `yc.payment.events`: `payment.succeeded`, `payment.failed`, `payment.refunded`
- From `yc.matching.events`: `matching.offer_accepted`, `matching.offer_exhausted`
- From `yc.trip.events`: `trip.picked_up`, `trip.delivered`, `trip.failed`, `trip.cancelled`
- From `yc.admin.events`: `admin.dispute_opened`, `admin.dispute_resolved`

`trip.cancelled` and `admin.dispute_opened` are not in the design's 5.7 consume list, but the
saga (6.5 step 5) and the diagram need them.

## Environment

See `.env.example`. Main keys:

- `DATABASE_URL`, `KAFKA_BROKERS`, `REDIS_URL`
- `JWT_PUBLIC_KEY_FILE`, `INTERNAL_SERVICE_SECRET`
- `OSRM_BASE_URL`, `SEED_PRICING`
- `QUOTE_TTL_HOURS`, `UNPAID_TIMEOUT_MINUTES`, `DISPUTE_WINDOW_HOURS`
- `PUPPETEER_EXECUTABLE_PATH`
- `S3_*` (bucket `yc-orders`)

## Design gaps and choices

- **Distance band tiers (design rule 3).** The old engine uses a flat per-km rate per vehicle.
  That logic is kept, because the old code wins on business logic. Km bands are not modelled.
- **Driver earning.** The driver earns the quote subtotal (old rule). Platform revenue is the
  platform fee plus the ETB rounding.
- **Customer chooses a driver.** The old `eligible-drivers` / `select-driver` flow belongs to
  matching-service, not here.
- **Reviews.** The old `/shipments/:id/ratings` moved to trip-service `POST /reviews`.
- **Order create needs Idempotency-Key.** This follows design 8.1 and CONVENTIONS 4. The apps
  must send the header.
- **Scheduled shipments.** `scheduleType`, `pickupSchedule` and `pickupWindowEnd` are kept, and
  the T-24 h reminder runs. The old "emergency fallback at T-30 min" and "overdue check" depend
  on matching-service reserving a driver early; they are left to matching-service, which gets
  `preferredDate`.
- **Contract PDF.** Rendered with puppeteer-core and the system Chromium. The HTML template has
  the old sections (route, cargo, price, timeline, parties) in a shorter layout. When no browser
  is available, generation is skipped and logged.
