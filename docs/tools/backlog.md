# Yene-Chinet backlog

Source for Jira (CSV import), GitHub issues and Trello. Members follow design section 12.4:
student-1 = M1 (gateway, identity, fleet), student-2 = M2 (customer, supply, mobile apps), student-3 = M3 (order, matching),
student-4 = M4 (payment, admin, admin-web), student-5 = M5 (packages, trip, notification, realtime).

Status on 2026-12-25: the team finished the planned build work early, inside Sprint 1 (all 18 feature PRs merged, CI green, release v1.0.0). The sprints were re-planned: Sprint 2 = documentation, Sprint 3 = presentation. Open: GitHub Projects board.

## Sprints

| Sprint | Start | End | Goal |
|---|---|---|---|
| Sprint 1 | 2026-12-21 | 2026-12-27 | Scaffold, shared packages, all services and apps, CI, course tools, release v1.0.0 |
| Sprint 2 | 2026-12-28 | 2027-01-03 | Project documentation (8-12 pages) |
| Sprint 3 | 2027-01-04 | 2027-01-10 | Presentation and live demo |

## Epics

| ID | Epic | Owner | Scope |
|---|---|---|---|
| E01 | Platform and shared packages | student-5 | Shared libraries in packages/: config, observability, events catalog + AsyncAPI, contracts, auth-kit, kafka-kit (outbox, idempotent consumer, DLQ), storage-kit. |
| E02 | Gateways | student-1 | api-gateway (routing, JWT check, rate limits) and realtime-gateway (Socket.IO rooms, Kafka bridge). |
| E03 | Identity service | student-1 | Accounts, roles, OTP, login lockout, RS256 access tokens, refresh rotation, Google login. |
| E04 | Customer and Supply services | student-2 | Customer profile and addresses; driver, agent and KYC modules in Supply. |
| E05 | Order and Pricing service | student-3 | Pricing engine and catalog, 14-state order machine, order saga, timers, contract PDF. |
| E06 | Matching service | student-3 | Driver search, scoring, offers, first-accept-wins locking. |
| E07 | Trip and Tracking service | student-5 | Trip lifecycle, live location, ETA, proofs, confirmations, reviews. |
| E08 | Payment and Wallet service | student-4 | Chapa adapter (mock/test), checkout, webhook, refunds, double-entry ledger, wallets, withdrawals. |
| E09 | Notification service | student-5 | Event-driven in-app, e-mail, SMS and push messages with templates. |
| E10 | Admin and Trust service | student-4 | Audit log, disputes, dashboard, Excel/CSV exports, settings. |
| E11 | Fleet service | student-1 | Fleet organisations, members, trucks, assignments, KPIs. |
| E12 | Client apps | student-2 | customer-app, driver-app, agent-app (Flutter); admin-web, fleet-web (React). |
| E13 | Infra, CI and quality | student-1 | Docker Compose, Kubernetes manifests, GitHub Actions CI, e2e order flow, contract tests. |
| E14 | Course tools and delivery | student-1 | Jira, GitHub, Figma, documentation (8-12 pages), presentation and live demo. |

## Sprint 1 (2026-12-21 to 2026-12-27)

| ID | Story | Epic | Owner | Points | Status |
|---|---|---|---|---|---|
| S01 | Monorepo scaffold, compose stack and CI workflows | E13 | student-1 | 3 | Done |
| S02 | Set up Jira project, sprints and backlog | E14 | student-1 | 2 | Done |
| S03 | Set up GitHub repo, labels, issues, project board, branch protection | E14 | student-1 | 2 | In Progress |
| S04 | Figma UI design file with design system and prototype flows | E14 | student-2 | 5 | Done |
| S05 | Shared packages: config, observability, events, contracts | E01 | student-5 | 5 | Done |
| S06 | Shared packages: auth-kit, kafka-kit, storage-kit | E01 | student-5 | 5 | Done |
| S07 | Order schema, pricing engine and catalog versions | E05 | student-3 | 5 | Done |
| S08 | Order state machine, saga, timers and contract PDF | E05 | student-3 | 8 | Done |
| S09 | Payment schema, Chapa adapter, checkout and webhook | E08 | student-4 | 5 | Done |
| S10 | Double-entry ledger, wallets, withdrawals, settlement | E08 | student-4 | 8 | Done |
| S11 | Identity: register, OTP, login lockout, refresh rotation | E03 | student-1 | 5 | Done |
| S12 | Customer service: profile, addresses, photo | E04 | student-2 | 3 | Done |
| S13 | API gateway: route table, JWT, rate limits, proxy | E02 | student-1 | 5 | Done |
| S14 | Supply: driver profile, vehicles, documents, presence | E04 | student-2 | 5 | Done |
| S15 | Supply: KYC case state machine, agent tasks, commissions | E04 | student-2 | 5 | Done |
| S16 | Matching: scoring, search, offers, first accept wins | E06 | student-3 | 8 | Done |
| S17 | Trip lifecycle, proofs and confirmations | E07 | student-5 | 5 | Done |
| S18 | Live tracking, route, ETA and reviews | E07 | student-5 | 5 | Done |
| S19 | Notification: templates, channels, inbox, consumers | E09 | student-5 | 5 | Done |
| S20 | Admin: audit log, disputes, dashboard | E10 | student-4 | 5 | Done |
| S21 | Admin: Excel/CSV exports and settings | E10 | student-4 | 3 | Done |
| S22 | Fleet: organisations, members, trucks, assignments, KPIs | E11 | student-1 | 5 | Done |
| S23 | Realtime gateway: Socket.IO rooms and Kafka bridge | E02 | student-5 | 5 | Done |
| S24 | admin-web: API remap, KYC queue, finance, disputes | E12 | student-4 | 5 | Done |
| S25 | End-to-end order flow test on Docker | E13 | student-1 | 3 | Done |
| S26 | Contract tests between services | E13 | student-3 | 3 | Done |
| S27 | customer-app: auth, order, payment, tracking screens | E12 | student-2 | 8 | Done |
| S28 | driver-app: KYC, job offers, trip, proofs, earnings | E12 | student-2 | 8 | Done |
| S29 | agent-app: tasks, vehicle form, commissions | E12 | student-2 | 5 | Done |
| S30 | fleet-web: dashboards on real data | E12 | student-1 | 5 | Done |
| S31 | Kubernetes manifests and image scan in CI | E13 | student-5 | 3 | Done |
| S34 | Release v1.0.0: dev to main | E14 | student-1 | 2 | Done |

## Sprint 2 (2026-12-28 to 2027-01-03)

| ID | Story | Epic | Owner | Points | Status |
|---|---|---|---|---|---|
| S32 | Project documentation (8-12 pages) | E14 | student-3 | 5 | To Do |

## Sprint 3 (2027-01-04 to 2027-01-10)

| ID | Story | Epic | Owner | Points | Status |
|---|---|---|---|---|---|
| S33 | Presentation and live demo (15 minutes) | E14 | student-4 | 3 | To Do |
