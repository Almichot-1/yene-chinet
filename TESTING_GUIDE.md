# Testing guide (for the project manager)

Everything runs locally with Docker. Nothing touches real money or real people: payments use a mock
Chapa, SMS is logged, e-mail goes to a local Mailpit inbox.

## 1. Start the system

Needs Docker with Compose v2 (about 8 GB RAM free), and free host ports 3000, 3001, 5440, 6380,
8025, 9100, 9101 and 19092.

```bash
cd yene-chinet
docker compose up -d --build        # first build takes 10–20 minutes (12 images)
docker compose ps                   # wait until every service shows "(healthy)"
```

| What | URL / value |
|---|---|
| REST API (gateway) | http://localhost:3000/api/v1 |
| Realtime (Socket.IO) | http://localhost:3001 (token in `auth.token`) |
| E-mail inbox (Mailpit) | http://localhost:8025 |
| Object storage console (MinIO) | http://localhost:9101, user `minioadmin`, password `minioadmin` |
| Admin login | `admin@yenechinet.local` / `ChangeMe123!` (super admin, seeded on first start) |
| OTP code for every sign-up | `123456` (local development only) |

Stop: `docker compose down` (add `-v` to wipe all data).

## 2. Automated checks

**End-to-end business flow** (Python 3, standard library only). Takes about 1 minute:

```bash
python3 infra/e2e/order_flow.py
```

It registers a customer and a driver, uploads driver documents, approves the KYC cases as admin,
puts the driver online, then runs the order through every service:
quote → order → checkout → mock payment → matching offer → accept → trip → pickup proof + customer
confirm → live location → delivery proof + confirm → driver wallet credited. It then checks the
ledger balances, the customer's notifications, the audit log and the order history. The last line
must be `E2E ORDER FLOW PASSED`.

The gateway allows 20 auth requests per minute per IP, so wait one minute before running it again.

**Unit and contract tests** (Node.js 20+ and pnpm 12):

```bash
pnpm install && pnpm run build:packages && pnpm run prisma:generate
pnpm run build && pnpm test          # 460+ tests, all must pass
```

**Admin web end-to-end tests:** `cd apps/admin-web && npm ci && npx playwright install chromium && npx playwright test` (stack must be running).

## 3. Manual / demo checks

1. **Admin dashboard:** `cd apps/admin-web && npm ci && npm run dev`, open http://localhost:5173 and log in as the admin.
   - **Shipments:** orders created by the e2e script with their status history.
   - **Verification:** the KYC case queue (approve / reject / request info).
   - **Finance:** wallets, ledger transactions, withdrawals, trial balance.
   - **Disputes, Settings, Audit logs**, and the live map.
   - **Export:** download orders as **Excel** with a status filter (report component).
2. **Fleet portal:** `cd apps/fleet-web && npm install && npm run dev`. Register a fleet owner, then log in.
   - Register through `POST /api/v1/auth/register` with `"role":"fleet_owner"` and OTP `123456`.
3. **Mobile apps (Flutter):** `flutter run --dart-define=BASE_URL=http://<your-ip>:3000/api/v1 --dart-define=SOCKET_URL=http://<your-ip>:3001` in `apps/customer-app`, `apps/driver-app` or `apps/agent-app`.
   - Flutter was not available on the build machine, so run `flutter analyze` first.
   - Each app needs its own Firebase config file for push (see the example file).
4. **API contracts:**
   - Every service has `services/<name>/openapi.yaml`. Open one in https://editor.swagger.io or the Swagger viewer in an IDE.
   - The events are in `docs/assignment/contracts/asyncapi.yaml`. Open it in https://studio.asyncapi.com.
5. **Notifications:** after the e2e run, see in-app messages via `GET /api/v1/notifications/me` (customer token). E-mails, when configured, appear in Mailpit.

## 4. Where to read more

- `docs/assignment/REQUIREMENTS_CHECK.md`: assignment requirements, each with evidence.
- `docs/assignment/COMPONENTS.md`: components, provided/required interfaces, reuse, composition.
- `docs/assignment/diagrams/`: UML component diagram (ball-and-socket) and the 4 workflows.
- `IMPLEMENTATION_REPORT.md`: what was migrated from the old system, checks run, known gaps.
- `docs/CONVENTIONS.md`: cross-service rules (saga, events, money in santim, error format).

## 5. Troubleshooting

| Symptom | Fix |
|---|---|
| A port is already in use | Change the left side of `ports:` in `docker-compose.yml` |
| `429 RATE_LIMITED` on `/auth/*` | Wait 60 s (20 auth requests per minute per IP) |
| A service is not healthy | `docker compose logs <service>`; usually Postgres or Redpanda were still starting. Run `docker compose up -d` again |
| Clean restart | `docker compose down -v && docker compose up -d --build` |
