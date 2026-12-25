# realtime-gateway — Realtime Gateway (edge)

Design sections 5.2 and 8.3. Socket.IO server for live tracking, offers and alerts. No database.
Port 3001. Uses `@socket.io/redis-adapter` so many pods share rooms.

## Run

```bash
pnpm install && pnpm run build:packages      # monorepo root, once
cd services/realtime-gateway
cp .env.example .env
npm run build && npm start                    # or: npm run dev
npm test                                      # unit + socket integration tests
```

Docker: `docker compose up -d realtime-gateway` (published on http://localhost:3001).

## Environment

`PORT`, `JWT_PUBLIC_KEY_FILE` (or `JWT_PUBLIC_KEY`), `JWT_ISSUER`, `INTERNAL_SERVICE_SECRET`,
`REDIS_URL`, `REDIS_ADAPTER_ENABLED`, `KAFKA_BROKERS`, `KAFKA_ENABLED`, `ORDER_SERVICE_URL`,
`ORDER_LOOKUP_TIMEOUT_MS`, `CORS_ORIGINS`.

## Docs

### Connecting

```js
const socket = io('http://localhost:3001', { transports: ['websocket'], auth: { token: accessToken } });
socket.on('connected', (m) => console.log(m.payload.rooms));
```

The handshake carries the access token (RS256, verified with the Identity public key). Identity comes
from the token only. A bad or missing token fails the handshake (`connect_error`). Reconnect with a fresh
token after a refresh.

Every server event has the body `{ eventId, type, timestamp, payload }`.

### Rooms (joined automatically from the token)

| Room | Who joins | Events |
|---|---|---|
| `user:{userId}` | every logged-in user | `notification.new`, `order.status`, `payment.status` |
| `driver:{driverId}` | drivers | `offer.new`, `offer.cancelled`, `trip.assigned`, `trip.status` |
| `dispatch` | ADMIN, SUPER_ADMIN | `dispatch.driver`, `order.created`, `trip.status`, `trip.location` |
| `org:{orgId}` | FLEET_OWNER with an org in the token | `fleet.trip.status`, `fleet.driver.status` |
| `order:{orderId}` | after `subscribe.order` (customer of the order, its driver, its org, admins) | `trip.location`, `trip.status`, `order.status` |

### Client → server

| Event | Body | Ack |
|---|---|---|
| `subscribe.order` | `{ orderId }` | `{ ok: true, room }` or `{ ok: false, error: "FORBIDDEN" \| "INVALID_ORDER_ID" }` |
| `unsubscribe.order` | `{ orderId }` | `{ ok: true }` |

Ownership is checked against order-service `GET /internal/orders/:id` (cached).

### Server → client payloads (design 8.3)

| Event | Payload |
|---|---|
| `offer.new` | `offerId, orderId, pickup, dropoff, distanceKm, priceSantim, expiresAt` |
| `offer.cancelled` | `offerId, reason` (pushed by Matching) |
| `trip.assigned` | `tripId, orderId, pickup, dropoff` |
| `order.status` | `orderId, status, at` |
| `trip.location` | `tripId, lat, lng, heading, speedKmh, etaMinutes` (pushed by Trip) |
| `trip.status` | `tripId, orderId, status, at` (+ `reason`, `cancelledBy`) |
| `dispatch.driver` | `driverId, lat, lng, online, tripId` |
| `notification.new` | `messageId, templateKey, title, body` (pushed by Notification) |
| `payment.status` | `paymentId, orderId, status (SUCCEEDED/FAILED/REFUNDED), amountSantim` |
| `fleet.trip.status`, `fleet.driver.status` | same as `trip.status` / `dispatch.driver` |

### Sources of messages

1. **Kafka bridge** (group `realtime-gateway`, in-memory LRU idempotency): `order.*`,
   `matching.offer_created`, `matching.offer_exhausted` (→ `order.status NO_DRIVER`), `trip.*`,
   `payment.succeeded|failed|refunded`, `supply.driver_online|offline`.
2. **`POST /internal/realtime/emit`** from other services (`RealtimeEmitRequest`): Trip pushes
   `trip.location` and intermediate `trip.status`; Matching pushes `offer.new`/`offer.cancelled`;
   Notification pushes `notification.new`.

`offer.new` is de-duplicated by `offerId`, because Matching may push it directly and the bridge also
sees `matching.offer_created`.
