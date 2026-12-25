# driver-app (Flutter)

Yene-Chinet driver app (role `DRIVER`). It talks only to the two edge services:

| What | Default (local docker compose) | `--dart-define` |
|---|---|---|
| API Gateway (REST) | `http://localhost:3000/api/v1` | `BASE_URL` |
| Realtime Gateway (Socket.IO) | `http://localhost:3001` | `SOCKET_URL` |

```bash
flutter pub get
flutter run --dart-define=BASE_URL=http://<host>:3000/api/v1 --dart-define=SOCKET_URL=http://<host>:3001
```

Firebase: add your own `android/app/google-services.json` (see `google-services.example.json`)
and `ios/Runner/GoogleService-Info.plist`; the old project's files were removed.

## API conventions used by the app

- Success envelope `{ success, data, message, meta? }`; lists are `data: [...]` + `meta { page, limit, total }`.
- Errors `{ error: { code, message, details, requestId } }` (parsed in `lib/core/api_client.dart` and `lib/core/envelope.dart`).
- Money from the API is integer santim (`...Santim`); repositories convert to ETB for display.
- `Idempotency-Key` (UUID, `lib/core/idempotency.dart`) on offer accept, withdrawals and disputes.
- Files: pre-signed upload (`ApiClient.uploadViaPresign` / `uploadBytesViaPresign`) → the business call sends the returned storage key.

## Endpoint map (old → new)

| Feature | Old | New (service) |
|---|---|---|
| Login / register / verify | `/auth/login`, `/auth/register`, `/auth/verify-otp` | `/auth/login`, `/auth/register` (role `DRIVER`), `/auth/otp/verify` (identity) |
| Resend OTP | UI timer only | `POST /auth/otp/send` (identity) |
| Refresh / logout | `/auth/refresh-tokens`, `/auth/logout` | `POST /auth/refresh` (reads `data.tokens`), `POST /auth/logout` (identity) |
| Forgot / reset PIN | `/auth/forgot-password`, `/auth/reset-password` | same paths (identity) |
| Driver profile | `GET/PATCH /drivers/me` | same (supply); language via `PATCH /drivers/me {preferredLanguage}` |
| Verification (register driver) | `POST /drivers/register` + ImgBB URLs | `PATCH /drivers/me` → `POST /drivers/me/documents/upload-url` → PUT → `POST /drivers/me/documents` → `POST /kyc/cases` (supply) |
| Profile photo | `PATCH /users/me/profile-picture` | presign → `PATCH /drivers/me {profilePhotoKey}` (supply) |
| Vehicles | `GET /vehicles/my`, `POST /vehicles` | `GET/POST/PATCH /drivers/me/vehicles` (supply) |
| Online / offline | `PATCH /drivers/me/status` + socket `driver:status` | `POST /drivers/me/online {lat,lng}`, `POST /drivers/me/offline` (supply) |
| Idle GPS | socket `gps:update` every 60 s | heartbeat `POST /drivers/me/location` every 30 s (supply) |
| Offers | `/matching/offers*` | `GET /offers/me`, `GET /offers?status=`, `GET /offers/:id`, `POST /offers/:id/accept` (Idempotency-Key), `POST /offers/:id/reject` (matching) |
| Trips list / detail | `GET /trips/my`, `GET /trips/:id` | `GET /trips/me?status=`, `GET /trips/:id` (trip) |
| Trip actions | `PATCH /trips/:id/status`, `/pickup-confirm`, `/delivery-confirm`, `PATCH /activate` | `POST /trips/:id/arrive-pickup`, `/pickup`, `/arrive-dropoff`, `/deliver`, `/cancel`, `/activate` (trip) |
| Proof photos | ImgBB URLs | `POST /trips/:id/uploads` → PUT → `photoIds` (trip) |
| Trip GPS | socket `gps:update` with tripId | batch `POST /trips/:id/location {points}` every 20 s (trip) |
| Route | `GET /trips/:id/route` | same (trip) |
| Wallet / earnings | `/drivers/me/wallet`, `/transactions`, `/withdrawals`, `/withdraw`, `/earnings/summary` | `GET /wallet/me`, `/wallet/me/summary`, `/wallet/me/transactions`, `GET/POST /wallet/me/withdrawals`, `POST /wallet/me/methods` (payment) |
| Notifications | `/notifications*`, `/notifications/fcm-token*` | `/notifications/me*`, `POST /notifications/devices`, `DELETE /notifications/devices/:token` (notification) |
| Disputes | `POST /trips/:id/dispute` | `POST /disputes {tripId, reason, description}` (admin) |

## Trip statuses

The API uses `ASSIGNED, DRIVER_EN_ROUTE, ARRIVED_PICKUP, PICKED_UP, IN_TRANSIT, ARRIVED_DROPOFF,
DELIVERED, CANCELLED, FAILED`. `Trip.legacyStatus` (lib/features/home/models/trip.dart) maps them to
the screen values (`assigned`, `driver_arriving`, `arrived_at_pickup`, `cargo_picked`, `in_transit`,
`arrived_at_dropoff`, `delivered`, `cancelled`, `failed`; `scheduled` = ASSIGNED scheduled trip not yet
started); `Trip.designStatus` keeps the raw value. After pickup / delivery proof the trip waits for the
customer's confirmation (or a 10-minute auto-confirm): `awaitingPickupConfirmation`,
`deliveryProofSubmitted`, `customerConfirmed`.

## Realtime

Messages are `{ eventId, type, timestamp, payload }`. The server joins `user:<id>` and `driver:<id>`
from the token; order rooms are requested with `subscribe.order {orderId}`. Events handled:
`offer.new`, `offer.cancelled`, `trip.assigned`, `trip.status`, `notification.new`.
The app no longer emits `gps:update`, `driver:status` or `join`.
