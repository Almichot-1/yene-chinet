# Assignment cross-check — SWEG5107 Group Project

Checked against `SCD_Group_Project_Assignment_5th_Year.pdf`. Yene-Chinet is a group-proposed project
(section 7: "Groups may propose their own project if it meets Sections 3–6"). It needs payment, so the
payment adapter is in scope.

Legend: ✅ met in the code · 🟡 partly met / needs a team step · ⬜ team deliverable outside the code.

## Section 2 — Learning outcomes

| Outcome | Status | Evidence |
|---|---|---|
| Identify components with provided and required interfaces | ✅ | 12 components, `docs/assignment/COMPONENTS.md` §1 |
| Compose and integrate, including at least one existing component | ✅ | Event-driven + hierarchical composition through gateways and Kafka. Reused: Chapa, Kafka/Redpanda, Redis, MinIO, PostgreSQL/Prisma, OSRM, FCM… (§4 of COMPONENTS.md) |
| Document interfaces with a standard contract | ✅ | 12 OpenAPI 3.1 files (all parse, 297 paths). AsyncAPI 3.0 for 50 events, valid per `asyncapi validate` (0 errors, 0 warnings) |
| Package and deploy independently | ✅ | 12 Docker images + `docker-compose.yml`; Kubernetes manifests in `infra/k8s` |
| Use professional tools | 🟡 | GitHub Actions workflows are ready (`.github/workflows`). Diagrams are ready for Visio. The Jira/Trello/Figma/Power BI outputs are team work (see Section 3) |

## Section 3 — Tools (at least two, with a short tool plan)

| Tool | Status | What exists / what the team does |
|---|---|---|
| **GitHub** | 🟡 | Ready: README with set-up steps; `ci.yml` (build + unit/contract tests + image build + Trivy scan on every push/PR); `images.yml` (push images); student packages with push steps. **Team:** create the organisation/repository, push the scaffold first, use one branch per feature with reviewed pull requests, and make meaningful commits by every member (section 10 checks contribution from repository history). No Git history was created here, by rule. |
| **Microsoft Visio** (4 workflows) | 🟡 | Source diagrams ready in `docs/assignment/diagrams/`: 1 business process (`workflow-1-business-process.png`, order lifecycle), 2 component interaction (`workflow-2-component-interaction.png`, order saga sequence), 3 data flow (`workflow-3-data-flow.png`, services → databases → Kafka → object storage), 4 deployment/CI-CD (`workflow-4-deployment-cicd.puml/.png`). **Team:** redraw them in Visio (.vsdx). If Google Cloud/Power BI are chosen, extend workflow 3 to show the cloud and dashboard. |
| Jira or Trello | ⬜ | Team: backlog, at least 3 sprints, burndown (Jira) or board (Trello). The team split in `README.md` / design 12.4 is a starting point. |
| Figma | ⬜ | Team: wireframes, mockups and a prototype. The 5 apps' screens exist and can be used as the reference. |
| Google Cloud / Python / Power BI / Excel | ⬜ | Optional. Data source ready: `GET /api/v1/admin/exports/{orders,trips,transactions,users,drivers}?format=xlsx|csv` gives filtered Excel/CSV of synthetic data for a Colab notebook or a Power BI dashboard. |

**Recommended tool plan** (meets "at least two"): GitHub (repository + Actions CI) and Microsoft Visio (4 workflows), optionally Trello for coordination. The team writes the short tool plan in its own words.

## Section 4 — Visio workflows (if Visio is chosen)

| No. | Workflow | Status | Source |
|---|---|---|---|
| 1 | Business process | 🟡 | `workflow-1-business-process.png`: register → order → pay → match → deliver → complete (state machine) |
| 2 | Component interaction | 🟡 | `workflow-2-component-interaction.png`: order saga sequence across Order, Payment, Matching, Supply, Trip, Notification, Kafka |
| 3 | Data flow | 🟡 | `workflow-3-data-flow.png`: each service's database, outbox → Kafka, object storage. Add Google Cloud / Power BI if chosen. |
| 4 | Deployment / CI-CD | 🟡 | `workflow-4-deployment-cicd.png`: commit → PR → CI jobs → image + scan → merge → push → Compose/K8s → smoke test |

🟡 = content ready; the team draws them in Visio.

## Section 5 — Component design requirements

| Requirement | Status | Evidence |
|---|---|---|
| At least 5 components, each with responsibility, provided and required interface | ✅ | 10 business services + 2 gateways (+5 clients, 7 shared libraries): `COMPONENTS.md` §1 |
| UML component diagram, ball-and-socket | ✅ | `diagrams/component-diagram.png/.svg/.puml` (+ detailed version) |
| Interface contracts (OpenAPI / AsyncAPI) | ✅ | `services/*/openapi.yaml`; `docs/assignment/contracts/asyncapi.yaml` (source: `packages/events/asyncapi.yaml`, generated from the event catalog) |
| Reuse at least one existing component, with the reason | ✅ | `COMPONENTS.md` §4 (selection criteria + reason per component) |
| Composition style and integration pattern stated | ✅ | `COMPONENTS.md` §3: event-driven + hierarchical; mediated + loose coupling (+ direct internal REST where needed) |
| Each deployable in its own image; compose file runs the whole system | ✅ | 12 Dockerfiles; `docker compose up -d --build` starts everything (verified: all 12 services healthy) |
| Unit tests + at least one integration or contract test | ✅ | 448 unit tests. Contract tests: producer-side validation in every outbox, 8 consumer tests, 5 consistency tests. End-to-end integration test `infra/e2e/order_flow.py` (passes). Playwright e2e for admin-web (57). |

## Section 6 — Common features

| Feature | Status | Evidence |
|---|---|---|
| Notification component triggered by events | ✅ | notification-service. In the e2e run, 6 in-app messages reached the customer, triggered by order/payment/trip events. E-mail goes to Mailpit (http://localhost:8025), SMS to the logged provider, push via FCM when configured. |
| Report management: filters + PDF or Excel export | ✅ | admin-service: `GET /admin/exports/orders?format=xlsx&status=DELIVERED` returned a valid Excel workbook with only the delivered orders. Async export jobs (`POST /admin/exports`) store the file in MinIO with a signed link. Contract PDF per order. |
| Payment adapter with sandbox / mock, never real money | ✅ | payment-service, Chapa adapter: `CHAPA_MODE=mock` locally (default when no key), Chapa test keys otherwise; production start refuses mock mode |
| Authentication + at least two roles | ✅ | 6 roles; RS256 JWT, refresh rotation, OTP, lockout; role guards in every service |

## Section 8 — Deliverables

| Deliverable | Status | Notes |
|---|---|---|
| 1. Project documentation (8–12 pages) | 🟡 | Material ready: design document, `COMPONENTS.md`, this file, `IMPLEMENTATION_REPORT.md`, `docs/CONVENTIONS.md`. **Team:** write the 8–12 page document in your own words (rule in section 10). |
| 2. Source code with README, compose/K8s files and tests | ✅ | `yene-chinet/` monorepo |
| 3. Tool plan and tool outputs | 🟡 | See Section 3 above |
| 4. 15-minute presentation with live demo | 🟡 | Demo script: `TESTING_GUIDE.md` §3 (admin web + e2e flow + live tracking) |

## Section 10 — Rules the team must handle

- **Explain your work.** Every member must be able to explain every part of the code and design during the presentation.
- **Individual contribution.** Every member must own at least one component and have commits in the repository. The student packages follow the design's team split, so each member pushes their own services.
- **Data.** Only synthetic data: the seeds and the e2e script create fake users (random 09… phones).
- **Citation.** Reused components, libraries and tools are listed in `CITATIONS.md`.
- **Deadline.** The PDF gives 18 December 2026 as the submission deadline. Check the current deadline with the instructor.
