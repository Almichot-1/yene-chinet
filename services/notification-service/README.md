# notification-service

Sends messages on four channels from one place (design 5.11): in-app (stored + Realtime Gateway
`notification.new` on `user:{userId}`), push (FCM), SMS (mySMSEthiopia), email (SMTP; Mailpit
locally). Port **3090**, database **notification_db**.

## Run

```bash
pnpm --filter "@yc/notification-service^..." run build
cd services/notification-service
cp .env.example .env
npx prisma generate && npx prisma migrate deploy
npm run dev
npm test
```

## How a send works

1. A caller (`POST /internal/notifications`) or an event handler asks for `templateKey` + `userId` + `data`.
2. Language: user preference → requested locale → Identity locale → `en`.
3. Channels: request or template default, then preferences. Notifications off keeps only the inbox.
   **OTP and MONEY templates always include SMS.**
4. A `messages` row and one `deliveries` row per channel are stored; deliveries go to BullMQ queue
   `notification.deliveries` (3 attempts, exponential backoff). Without Redis the same policy runs
   in-process. The caller never waits for a provider.
5. After the last failed attempt the delivery is `DEAD`, a `dead_letters` row is written,
   `notification.failed` is published and an `NOTIFICATION_DEAD_LETTER` error log is raised.
6. OTP text is blanked (`[redacted]`) once its delivery is final; the code is never stored in `data`.

## Templates

Seeded on startup (idempotent; admin edits are new versions and are never overwritten):
the design keys (`otp_code`, `order_created`, `payment_received`, `offer_new`, `driver_assigned`,
`trip_started`, `trip_delivered`, `earnings_credited`, `withdrawal_approved`, `kyc_approved`,
`kyc_rejected`, `dispute_opened`, `dispute_resolved`, …) and every old push text from the old
`src/utils/locales.ts` as `legacy.<key>` in en/am/om/ti (`{x}` → `{{x}}`).

## API (through the gateway, `/api/v1`)

| Method | Path | Auth |
|---|---|---|
| POST | `/notifications/devices` · POST `/notifications/devices/unregister` · DELETE `/notifications/devices/:token` | User |
| GET | `/notifications/me` (meta.unreadCount) · GET `/notifications/me/unread-count` | User |
| POST | `/notifications/me/:id/read` · POST `/notifications/me/read-all` | User |
| DELETE | `/notifications/me/:id` · POST `/notifications/me/delete` | User |
| GET/PATCH | `/notifications/me/preferences` | User |
| GET | `/admin/notifications/templates` · PUT `/admin/notifications/templates/:key` | Admin |
| POST | `/admin/notifications/broadcast` · POST `/admin/notifications/send` (old) | Admin |
| GET | `/admin/notifications/log` | Admin |
| POST | `/internal/notifications` | Service token |

## Events

Consumes all `yc.*.events` topics; mapped events include order/payment/matching/trip/wallet/
withdrawal/KYC/commission/dispute/review/fleet events, and `customer.profile_updated` (syncs
language and the notifications switch). Publishes `notification.sent` and `notification.failed`.

## Known gaps

* Broadcast by **city** returns 422 `CITY_FILTER_UNSUPPORTED`: no service exposes users by city.
* Supply driver language preference is not read yet (Identity locale / request locale are used).
