# trip-service — Trip and Tracking Service

Design section 5.9. Modules: `trip` (lifecycle, proofs, confirmations), `tracking` (location batches,
ETA, route), `review` (ratings and moderation). Port 3070, database `trip_db`.

## Run

```bash
pnpm install                      # from the monorepo root, once
pnpm run build:packages           # shared packages
cd services/trip-service
cp .env.example .env              # edit values
npx prisma generate
npx prisma migrate deploy         # needs DATABASE_URL
npm run build && npm start        # or: npm run dev
npm test                          # unit tests
```

With Docker: `docker compose up -d trip-service` from the monorepo root.

## Environment

See `.env.example`. Main keys: `DATABASE_URL`, `KAFKA_BROKERS`, `REDIS_URL`, `JWT_PUBLIC_KEY_FILE`,
`INTERNAL_SERVICE_SECRET`, `ORDER_SERVICE_URL`, `IDENTITY_SERVICE_URL`, `REALTIME_GATEWAY_URL`,
`OSRM_BASE_URL`, `ARRIVAL_RADIUS_METERS`, `ALLOW_ARRIVAL_OUTSIDE_RADIUS`, `AUTO_CONFIRM_MINUTES`,
`LOCATION_RETENTION_DAYS`, `S3_*` (bucket `yc-proofs`), `QUEUES_ENABLED`.

## Lifecycle

`ASSIGNED → DRIVER_EN_ROUTE → ARRIVED_PICKUP → PICKED_UP → IN_TRANSIT → ARRIVED_DROPOFF → DELIVERED`,
plus `CANCELLED` (only before pickup) and `FAILED`.

* The trip is created on `order.assigned` with the `tripId` chosen by order-service; pickup/drop-off,
  cargo, customer and org are snapshotted from `GET /internal/orders/:id`.
* The first location batch, `POST /trips/:id/activate` or arrive-pickup leaves `ASSIGNED` → `trip.started`.
* `arrive-pickup` needs GPS within `ARRIVAL_RADIUS_METERS` (500 m). Without a GPS fix the arrival is
  accepted and flagged `arrivalGpsUnverified`.
* `pickup` stores photo proofs (status `PICKED_UP`). The customer confirms through order-service
  (`POST /orders/:id/confirm-pickup` → `POST /internal/trips/:id/confirmations`) or the 10-minute
  auto-confirm job confirms with `pickupAutoConfirmed=true`. Then status `IN_TRANSIT` and `trip.picked_up`.
* `deliver` stores the delivery proof (`deliveryProofAt`). Customer confirm or auto-confirm → `DELIVERED`
  and `trip.delivered` (Payment credits the driver on this event).
* Driver cancel before pickup → `trip.cancelled {cancelledBy: "DRIVER"}` (order goes back to SEARCHING).
  After pickup a driver gets `422 USE_DISPUTE`; an admin cancel after pickup marks the trip `FAILED`.
* `order.cancelled` closes an open trip (`CANCELLED` before pickup, `FAILED` after).

## Events

* Publishes (outbox): `trip.started`, `trip.picked_up`, `trip.delivered`, `trip.cancelled`, `trip.failed`,
  `review.created`, `rating.updated`.
* Consumes: `order.assigned`, `order.cancelled` (idempotent, `processed_events`).

## Realtime

Calls the Realtime Gateway `POST /internal/realtime/emit` (fail soft):

* `trip.location {tripId, lat, lng, heading, speedKmh, etaMinutes}` → `order:{orderId}`, `dispatch` on every batch.
* `trip.status {tripId, orderId, status, at}` → `driver:{driverId}` always; to `order:{orderId}`/`dispatch`
  for statuses without a Kafka event (ARRIVED_PICKUP, PICKED_UP, ARRIVED_DROPOFF, delivery proof). The
  gateway pushes the other statuses from the trip events.
* `fleet.trip.status` → `org:{orgId}` when the trip belongs to an org.

## Files

Proof photos: `POST /trips/:id/uploads {contentType, sizeBytes}` returns a pre-signed PUT URL and a
`photoId` (storage key `proofs/<tripId>/<uuid>.jpg`). The app uploads, then sends the ids in
`pickup`/`deliver`. The service checks the key belongs to the trip and sniffs the image bytes.

## Background jobs (BullMQ queue `trip.timers`)

`auto-confirm` (10 min after proof), `persist-locations` (DB write of location batches),
`cleanup-locations` (daily, deletes raw points older than 90 days). Without Redis the delayed jobs run
in-process (dev only).

## Old features kept here (no slot in the design table)

`GET /trips/me` (old `/trips/my`), `GET /trips/:id/location`, `GET /trips/:id/route`,
`GET /trips/:id/photos`, `POST|PATCH /trips/:id/activate`, `GET /trips/by-order/:orderId`,
`GET /reviews/user/:userId[/summary]`, `GET /reviews/trip/:tripId`. Reviews are allowed when the order is
`DELIVERED` or `COMPLETED` (old app rule; the design says `COMPLETED`).
