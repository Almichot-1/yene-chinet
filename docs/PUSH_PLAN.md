# GitHub push plan — 5 members

Goal (assignment sections 3 and 10): one repository, a branch per feature, pull requests with review,
meaningful commits by every member, and GitHub Actions green on every push. Ownership follows design
§12.4. Every member owns real components and pushes them, and the reviewer is that member's backup.

| Member | Owns (pushes) | Reviews for |
|---|---|---|
| **M1 (integrator)** | repo scaffold, `services/api-gateway`, `services/identity-service`, `services/fleet-service`, `apps/fleet-web` | M2 |
| **M2** | `services/customer-service`, `services/supply-service`, `apps/customer-app`, `apps/driver-app`, `apps/agent-app` | M1, M5 |
| **M3** | `services/order-service`, `services/matching-service` | M4 |
| **M4** | `services/payment-service`, `services/admin-service`, `apps/admin-web` | M3 |
| **M5** | `packages/*` (shared libraries), `services/trip-service`, `services/notification-service`, `services/realtime-gateway` | M2 |

Use the zips in `release/`: `00-shared-and-scaffold.zip` and `student-1.zip` … `student-5.zip`
(student-N = member N).

Each person must push only code they have read and can explain. The presentation checks this.

---

## Repository

**https://github.com/Almichot-1/yene-chinet** (private). Step 0 below is already done: `main` holds
the scaffold. M1 adds each teammate in Settings → Collaborators → Add people, and each teammate
accepts the e-mail invite.

Branch protection on a private repo needs GitHub Pro, so it is not switched on. The team rule
applies anyway: **nobody pushes to `dev` or `main` directly**. Everything goes through a pull request that
the reviewer approves and that has green CI.

## Branches

```
feature/<name> ──PR──► dev  (integration: every member merges here, CI runs on each PR and push)
                        │
                        └──PR──► main  (stable release for the project manager and the submission)
```

- **`dev` is the default branch**, so new pull requests target it automatically.
- Create every feature branch from `dev`, and open every PR into `dev`.
- Only M1 opens the final `dev → main` PR, after the whole system passes on `dev` (step 4).

## Step 0 — M1 creates the repository (once) — DONE

1. On GitHub: create the organisation (or repo) `yene-chinet` (private), and add M2–M5 as collaborators.
2. Settings → Branches → protect `main`: require a pull request, 1 approval, and the `ci` checks to pass.
3. Locally:

```bash
unzip 00-shared-and-scaffold.zip && cd 00-shared-and-scaffold
cp infra/gitignore.template .gitignore
mkdir -p ../packages-for-m5 && mv packages ../packages-for-m5/   # M5 pushes the shared packages
git init -b main
git remote add origin https://github.com/Almichot-1/yene-chinet.git

git add package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json .npmrc .env.example .gitignore README.md TESTING_GUIDE.md INTEGRATOR.md
git commit -m "chore: monorepo scaffold (pnpm workspaces, base tsconfig)"
git add docker-compose.yml infra/
git commit -m "infra: docker compose stack, postgres init, k8s manifests, monitoring"
git add docs/
git commit -m "docs: design document, conventions, assignment and migration notes"
git add .github/
git commit -m "ci: build, test, image and scan workflows"
git add services apps
git commit -m "chore: empty service and app folders with compose env files"
git push -u origin main
```

Give the `packages-for-m5/packages` folder to M5 (or M5 takes it from their own copy of the scaffold zip).

---

## Step 1 — everyone (once)

```bash
git clone https://github.com/Almichot-1/yene-chinet.git && cd yene-chinet
unzip ~/Downloads/student-N.zip -d /tmp/pkg      # N = your member number
```

For every feature below: create the branch, copy your folder in, make the commits listed, push,
open a PR to **`dev`**, ask your reviewer, and merge when CI is green.

```bash
git checkout dev && git pull
git checkout -b feature/<name>
cp -r /tmp/pkg/student-N/services/<service> services/       # or apps/<app> into apps/
# ...commits below...
git push -u origin feature/<name>        # then open the pull request on GitHub
```

Commit messages: `feat(<service>): …`, `test(<service>): …`, `docs(<service>): …`.

---

## Step 2 — merge order

Services build independently once the shared packages are on `dev`, so only the first two steps
are strict.

1. M1 scaffold (step 0)
2. **M5 `feature/shared-packages`** (every service's CI needs it)
3. In parallel: M1 identity + gateway, M3 order, M4 payment, M5 trip + notification, M2 supply + customer
4. Then: M3 matching, M1 fleet, M4 admin, M5 realtime-gateway
5. Last: apps (M2 mobile apps, M4 admin-web, M1 fleet-web)
6. M1 checks the merged `dev`, then opens the release PR `dev → main` (step 4)

---

## Step 3 — what each member commits

Paths are relative to the service folder (e.g. `src/modules/trip` means `services/trip-service/src/modules/trip`).
Copy the whole folder first, then `git add` the parts in this order. **Always finish a feature with**
`git add services/<svc>` (or `apps/<app>`) + the docs commit, so nothing is left uncommitted.

### M5 — shared packages, trip, notification, realtime

`feature/shared-packages` (copy `packages/` from the scaffold zip):
1. `git add packages/config packages/observability`: `feat(packages): config validation and observability (logger, health, metrics)`
2. `git add packages/events`: `feat(events): event catalog, envelope, AsyncAPI contract and validator`
3. `git add packages/contracts`: `feat(contracts): error format, idempotency, money helpers, enums`
4. `git add packages/auth-kit`: `feat(auth-kit): JWT guard, roles, service tokens, internal client`
5. `git add packages/kafka-kit packages/storage-kit`: `feat(kafka-kit,storage-kit): outbox, idempotent consumer, DLQ; pre-signed uploads`

`feature/trip-service`:
1. `services/trip-service/prisma` + `package.json tsconfig*.json`: `feat(trip): schema and migration`
2. `src/modules/trip` + `src/infra`: `feat(trip): trip lifecycle, proofs, confirmations`
3. `src/modules/tracking` (location, route, ETA) and `src/modules/review`: `feat(trip): tracking and reviews`
4. `src/events src/internal src/*.ts`: `feat(trip): events, internal API, app wiring`
5. `test/`: `test(trip): state machine and review rules`
6. `Dockerfile openapi.yaml README.md .env.example compose.env`: `docs(trip): OpenAPI, Dockerfile, README`

`feature/notification-service`: the same pattern, with modules templates, channels/delivery and inbox, then consumers, then tests, then docs.
`feature/realtime-gateway`: socket server + rooms → Kafka bridge → internal emit → tests → docs.

### M1 — identity, gateway, fleet, fleet-web

`feature/identity-service`:
1. prisma schema + migration + package files: `feat(identity): accounts, sessions, OTP schema`
2. `src/common src/infra src/config.ts`: `feat(identity): PII encryption, phone rules, messaging`
3. `src/modules/auth`: `feat(identity): register, OTP, login lockout, refresh rotation, Google`
4. `src/modules/users src/modules/admin-users src/internal`: `feat(identity): users, admin actions, internal API`
5. `test/`: `test(identity): sessions, OTP, helpers, cleanup`
6. docs/Dockerfile: `docs(identity): OpenAPI, README, Dockerfile`

`feature/api-gateway`: route table → middleware (JWT, rate limit, proxy) → tests → docs.
`feature/fleet-service`: schema → orgs/members/trucks → assignments + KPIs → consumers → tests → docs.
`feature/fleet-web`: API client + login → controllers on real data → pages → README.

### M2 — customer, supply, mobile apps

`feature/customer-service`: schema → profile/addresses/photo → consumer + internal → tests → docs.
`feature/supply-service` (the largest one; one commit per module):
1. schema + migration: `feat(supply): drivers, agents, KYC schema`
2. `src/modules/driver`: `feat(supply): driver profile, vehicles, documents, presence`
3. `src/modules/kyc`: `feat(supply): KYC case state machine and approvals`
4. `src/modules/agent`: `feat(supply): agent tasks, field visits, commissions`
5. `src/events src/internal src/common`: `feat(supply): consumers, internal API (eligible, lock)`
6. `test/`, then docs.

`feature/customer-app`, `feature/driver-app`, `feature/agent-app`: core (config, API client, auth) → data layer → screens → README.

### M3 — order and matching

`feature/order-service`:
1. schema + migration: `feat(order): orders and pricing catalog schema`
2. `src/modules/pricing`: `feat(pricing): pricing engine, catalog versions, admin catalog`
3. `src/modules/order/order-state.machine.ts order-transitions.ts`: `feat(order): order state machine`
4. rest of `src/modules/order`: `feat(order): order API, saga, timers, contract PDF`
5. `src/events src/internal src/infra`: `feat(order): consumers and internal API`
6. `test/`: `test(order): state machine, pricing parity, saga, contract tests`
7. docs.

`feature/matching-service`: schema → scoring → engine (search, offers, first accept wins) → offers API + admin config → jobs + consumer → tests → docs.

### M4 — payment, admin, admin-web

`feature/payment-service`:
1. schema + migration (ledger triggers): `feat(payment): payments and ledger schema`
2. `src/modules/payments`: `feat(payment): Chapa adapter (mock/test), checkout, webhook, refunds`
3. `src/modules/wallet src/modules/admin`: `feat(wallet): double-entry ledger, wallets, withdrawals, admin finance`
4. `src/events src/internal`: `feat(payment): settlement on trip.delivered, dispute holds`
5. `test/`: `test(payment): ledger rules, idempotent checkout, contract tests`
6. docs.

`feature/admin-service`: schema (+ append-only audit trigger) → audit → disputes → back-office (dashboard, exports, settings) → tests → docs.
`feature/admin-web`: API remap + auth → KYC queue → finance/disputes → tests → README.

---

## Step 4 — M1 checks `dev`, then releases to `main`

```bash
git checkout dev && git pull
pnpm install && pnpm run build:packages && pnpm run prisma:generate && pnpm run build && pnpm test
docker compose up -d --build && python3 infra/e2e/order_flow.py     # must print E2E ORDER FLOW PASSED
```

Then release:

```bash
gh pr create --base main --head dev --title "Release v1.0.0" --body "All services merged and checked on dev"
# after the reviewer approves and CI is green: merge on GitHub, then
git checkout main && git pull && git tag v1.0.0 && git push --tags
```

## Rules for every PR

- CI green (build, unit + contract tests, image build).
- One approval from the reviewer in the table.
- No `.env`, keys, `node_modules`, `dist` or `generated/` (the `.gitignore` handles these).
- Touch only folders you own; ask the owner for changes elsewhere.
