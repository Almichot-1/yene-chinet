# customer-app (Flutter)

Customer mobile app for Yene-Chinet. Talks to the microservices through the
**API Gateway** (REST) and the **Realtime Gateway** (Socket.IO), per
`docs/microservices/Yene-Chinet_Microservices_Design.md` sections 5.2, 8.1–8.3.

## Configuration (`--dart-define`)

| Flag | Default | Meaning |
|---|---|---|
| `BASE_URL` | `http://localhost:3000/api/v1` | API Gateway |
| `SOCKET_URL` | `http://localhost:3001` | Realtime Gateway (separate service) |
| `GEBETAMAP_API_KEY` | empty | Map routing/geocoding key |
| `SCHEDULED_SHIPMENT_ENABLED` | `false` | Scheduled pickups |

```bash
flutter pub get
flutter run --dart-define=BASE_URL=http://10.0.2.2:3000/api/v1 --dart-define=SOCKET_URL=http://10.0.2.2:3001
```

Firebase: add your own `android/app/google-services.json` (see
`google-services.example.json`) and `ios/Runner/GoogleService-Info.plist`.
The old project's files were removed.

## API conventions used by the app

- Success: `{ success, data, message, meta }`; lists put the array in `data` and
  paging in `meta { page, limit, total }`.
- Errors: `{ error: { code, message, details, requestId } }` — `ApiClient` reads
  `error.message`, field errors from `error.details.fields`, and
  `ApiException.code`.
- Money is integer santim (`...Santim`); `lib/shared/utils/money.dart` converts to
  ETB for display. Quotes are normalised in `normalizeQuote()`.
- `Idempotency-Key` is sent on order create, checkout and dispute
  (`lib/shared/utils/idempotency.dart`; the key is reused on retry).
- Statuses are the design values (order: DRAFT … REFUNDED; trip: ASSIGNED …
  DELIVERED; offer: PENDING …). `Shipment.displayStatus()` maps them to the labels
  the screens use.

## Endpoint map (old → new)

| Feature | Old | New |
|---|---|---|
| Register / verify / resend OTP | `/auth/register`, `/auth/verify-otp`, (none) | `/auth/register`, `/auth/otp/verify`, `/auth/otp/send` |
| Login / refresh / logout | `/auth/login`, `/auth/refresh-tokens`, `/auth/logout` | `/auth/login`, `/auth/refresh`, `/auth/logout` (all return `data.user` + `data.tokens`) |
| Forgot / reset password | same | `/auth/forgot-password`, `/auth/reset-password` |
| Account | `GET /users/me` | `GET /users/me` (identity) |
| Profile, address, notifications switch | `PATCH /users/me` | `GET/PATCH /customers/me` |
| Profile photo | ImgBB proxy + `PATCH /users/me/profile-picture` | `POST /customers/me/photo/upload-url` → PUT → `PATCH /customers/me/photo {fileKey}`; `DELETE /customers/me/photo` |
| Orders | `/shipments`, `/shipments/my`, `/shipments/:id` | `POST /orders` (Idempotency-Key), `GET /orders`, `GET /orders/:id/track` |
| Cargo photos | ImgBB proxy | `POST /orders/photos/upload-url` → PUT → storage key in `cargoPhotos` |
| Quote | `/pricing/quote`, `/shipments/estimate-price` | `POST /quotes` |
| Catalog | `/pricing/catalog` | `/pricing/catalog` |
| Pay | `POST /payments/init` | `POST /orders/:id/checkout` (Idempotency-Key) |
| Verify payment | `GET /payments/verify?tx_ref=` | same (status SUCCEEDED/FAILED/… mapped) |
| Start matching | `POST /matching/:id/start` | automatic after payment; app reads order status (`retry-match` after NO_DRIVER) |
| Cancel | `POST /matching/:id/cancel` | `POST /orders/:id/cancel {reason}` |
| Pick a driver | `/matching/:id/eligible-drivers`, `/select-driver`, `/matching/offers/:id` | `/offers/orders/:id/eligible-drivers`, `/offers/orders/:id/select-driver`, `/offers/:id` |
| Confirm delivery | `PUT /shipments/:id/customer-confirm` | `POST /orders/:id/confirm-delivery` |
| Confirm pickup | (none) | `POST /orders/:id/confirm-pickup` (repository method; trip auto-confirms after 10 min) |
| Rate | `POST /shipments/:id/ratings` | `POST /reviews {tripId, rating, comment}` |
| Dispute | `POST /trips/:id/dispute` | `POST /disputes {orderId, tripId, reason, note}` |
| Tracking | `/trips/:id/location`, `/trips/:id/route` | same (trip-service) |
| Contract PDF | `/contracts/<file>?token=` | `GET /orders/:id/contract` → signed URL |
| Counters | `/shipments/active-count`, `/drivers/online-count`, `/payments/pending-count` | `/orders/active-count`, same, same |
| Nearby drivers | `/drivers/nearby` | same (supply-service) |
| Notifications | `/notifications`, `/:id/read`, `/mark-all-read`, `/unread-count`, `DELETE /:id` | `/notifications/me`, `POST /me/:id/read`, `POST /me/read-all`, `/me/unread-count`, `DELETE /me/:id` |
| FCM token | `/notifications/fcm-token`, `/fcm-token/unregister` | `POST /notifications/devices`, `DELETE /notifications/devices/:token` |

## Realtime (Realtime Gateway)

Handshake sends `auth.token`. Messages arrive as `{ eventId, type, timestamp, payload }`
and `SocketService.on` hands the `payload` to handlers. The app emits
`subscribe.order {orderId}` / `unsubscribe.order` (no more `join`/`leave` rooms) and
listens to `order.status`, `trip.status`, `trip.location` and `notification.new`.
