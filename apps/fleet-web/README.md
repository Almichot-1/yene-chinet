# fleet-web — Yene-Chinet Fleet Portal (React + Vite)

Fleet owners manage their organization, drivers, trucks and order assignments (design 5.6).

```bash
cp .env.example .env    # VITE_API_BASE_URL, VITE_WS_BASE_URL
npm install
npm run dev             # http://localhost:5173
npm run build
```

- Login: `POST /auth/login` (phone or email + password); only `FLEET_OWNER` accounts are let in. Tokens are refreshed with `POST /auth/refresh`.
- Data (fleet-service, scoped by the token's orgId): `GET/PATCH /fleet/orgs/me`, `GET /fleet/orgs/me/overview`, `GET|POST /fleet/orgs/me/drivers`, `GET|POST /fleet/orgs/me/trucks`, `GET|POST /fleet/orgs/me/assignments`, `GET /fleet/orgs/me/analytics`, `GET /fleet/orgs/me/members`, `POST /fleet/orgs/me/members/invite`; org orders from order-service `GET /fleet/orgs/:orgId/orders`.
- Realtime: Socket.IO room `org:{orgId}` — `fleet.trip.status`, `fleet.driver.status` trigger a refresh.
- Money is integer santim on the wire and shown as ETB.
- Open item: there is no endpoint that lists unassigned orders for fleets; the Shipments page lists the org's orders and accepts an order ID to assign any other order.
