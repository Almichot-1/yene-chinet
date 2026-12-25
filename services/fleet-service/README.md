# fleet-service

Fleet-owner organizations: members, invites, org drivers and trucks, load assignments and
daily KPIs (design 5.6). Port **3040**, database **fleet_db**.

## Run

```bash
pnpm --filter "@yc/fleet-service^..." run build
cd services/fleet-service
cp .env.example .env
npx prisma generate && npx prisma migrate deploy
npm run dev
npm test
```

## Org scoping

Every `/fleet/orgs/me/*` call resolves the org with `OrgContext`: the token's `orgId` is used
only if the caller is still a member; otherwise the caller's membership decides. A fleet owner
without an org gets one on first `GET/PATCH /fleet/orgs/me`, and Fleet calls Identity
`PATCH /internal/users/:id/org` so the next access token carries `orgId`. Paths with ids
(trucks, drivers, assignments) are always filtered by the resolved org.

## API (through the gateway, `/api/v1`)

| Method | Path | Auth |
|---|---|---|
| GET/PATCH | `/fleet/orgs/me` | Fleet Owner |
| GET | `/fleet/orgs/me/members` · POST `/fleet/orgs/me/members/invite` · POST `/fleet/invites/:id/accept` | Fleet Owner |
| GET | `/fleet/orgs/me/overview`, `/fleet/orgs/me/analytics?from&to` | Fleet Owner |
| GET/POST | `/fleet/orgs/me/drivers` · DELETE `/fleet/orgs/me/drivers/:driverId` | Fleet Owner |
| GET/POST | `/fleet/orgs/me/trucks` · PATCH `/fleet/orgs/me/trucks/:id` | Fleet Owner |
| GET/POST | `/fleet/orgs/me/assignments` | Fleet Owner |
| GET | `/admin/orgs`, `/admin/orgs/:id` · POST `/admin/orgs/:id/verify` | Admin |
| GET | `/internal/orgs/:id`, `/internal/orgs/by-member/:userId`, `/internal/orgs/:id/drivers` | Service token |

Old features: the old fleet "claim" + "assign" (`/matching/:shipmentId/claim|assign`) became
`POST /fleet/orgs/me/assignments` (Order decides; if the order is SEARCHING it offers it to that
driver first). The old admin companies list is customer-service `GET /admin/customers?company=true`.

## Events

* Publishes: `fleet.org_verified`, `fleet.assignment_created`, `fleet.driver_attached` (outbox).
* Consumes: `order.created` (no action), `order.assigned` (confirm assignment, KPI),
  `trip.delivered` (KPI), `supply.driver_online/offline` (online flag), `wallet.credited` (revenue KPI).
* BullMQ repeatable job `fleet.kpi` (`KPI_CRON`, default 00:05 UTC) refreshes driver/truck counts.

## Known gaps

* Trucks start with `kycStatus=PENDING`; Supply has no internal endpoint to open a KYC case for an
  org truck yet, so approval must be wired when Supply exposes one.
