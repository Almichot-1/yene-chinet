# admin-service — Admin and Trust Service

Back office, audit trail, dispute cases and exports (design 5.12). Port **3100**, database **admin_db**.
Modules: `src/modules/back-office`, `src/modules/dispute`, `src/modules/audit`.

## What it does
- **Disputes** for parties (`/disputes/*`) and staff (`/admin/disputes/*`). A dispute can be opened when the
  order is `PICKED_UP`, `IN_TRANSIT`, `DELIVERED` (within 48 h) or `DISPUTED`, by the order's customer or
  driver, once per opener while open. Resolution (`REFUND_CUSTOMER | PAY_DRIVER | PARTIAL | CLOSE`) publishes
  `admin.dispute_resolved`; Order, Payment and Wallet, and Trip act on it. Escalated disputes need a Super Admin.
- **Audit**: every admin action here writes one `audit_logs` row and publishes `admin.action_performed`.
  All `yc.*.events` topics are consumed and stored as compact rows (`source = EVENT`). The table is
  append-only (a DB trigger blocks UPDATE/DELETE/TRUNCATE). Sensitive rows (settings, flags, exports,
  money events, role changes) are visible to `SUPER_ADMIN` only.
- **Back office**: dashboard summary from 60-second snapshots (BullMQ), old analytics overview/revenue,
  dispatch map (Supply online drivers + Trip active trips), user search (Identity), CSV/XLSX exports
  (data from the owning services, files in bucket `yc-exports`), settings and feature flags (Super Admin),
  broadcast through Notification.

It owns no domain data of other services: KYC, orders, trips, payments, withdrawals and pricing admin
live in their owning services and are reached through the gateway's `/api/v1/admin/<resource>` routing.

## Run
```bash
pnpm install                       # from the repo root
pnpm run build:packages            # shared packages
cd services/admin-service
cp .env.example .env               # fill in local values
npx prisma generate
npx prisma migrate deploy          # applies init + audit append-only trigger
npm run build && npm start         # or: npm run dev
npm test
```
With Docker: `docker compose up -d --build admin-service` from the repo root.

## Environment
See `.env.example`. Service-specific keys: `JOBS_ENABLED`, `SNAPSHOT_REFRESH_SECONDS`,
`SNAPSHOT_MAX_AGE_SECONDS`, `DISPUTE_WINDOW_HOURS`, `EXPORT_MAX_ROWS`, `S3_BUCKET`, `REALTIME_PUBLIC_URL`.

## Events
- Publishes: `admin.dispute_opened`, `admin.dispute_resolved`, `admin.action_performed`, `admin.settings_changed`.
- Consumes: all `yc.*.events` (audit copy).
