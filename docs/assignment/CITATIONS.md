# Citations — reused components, data and tools (assignment section 10)

## Reused software (runtime)

| Component | Licence | Use |
|---|---|---|
| Node.js 20, TypeScript 5.9 | MIT / Apache-2.0 | Runtime and language |
| NestJS 11 | MIT | Service framework |
| Prisma 6.19 | Apache-2.0 | ORM and migrations |
| PostgreSQL 16 | PostgreSQL Licence | One database per service |
| Apache Kafka protocol via Redpanda 24.2 (local) | BSL 1.1 (Redpanda Community) | Event bus |
| KafkaJS 2.2 | MIT | Kafka client |
| Redis 7, ioredis 5 | BSD-3 / MIT | GEO, locks, cache, rate limits |
| BullMQ 5 | MIT | Delayed and repeatable jobs |
| Socket.IO 4 + @socket.io/redis-adapter | MIT | Realtime gateway |
| MinIO (Chainguard image), AWS SDK v3 for S3 | AGPL-3.0 (server, unmodified, separate process) / Apache-2.0 | Object storage via storage-kit |
| http-proxy-middleware 3 | MIT | API Gateway proxy |
| jsonwebtoken, bcryptjs, google-auth-library | MIT / MIT / Apache-2.0 | Tokens, password hashing, Google login |
| Zod 3 | MIT | Request validation |
| pino, prom-client | MIT / Apache-2.0 | Logs and metrics |
| firebase-admin, nodemailer | Apache-2.0 / MIT-0 | Push and e-mail |
| puppeteer-core + Chromium | Apache-2.0 / BSD | Contract PDF |
| ExcelJS | MIT | XLSX exports |
| Flutter, Dart packages (dio, flutter_secure_storage, geolocator, image_picker, socket_io_client, easy_localization, …) | BSD-3 / MIT | Mobile apps |
| React, Vite, Tailwind, zustand, lucide-react, Playwright, Vitest | MIT / Apache-2.0 | Web apps and their tests |

## External services (sandbox only)

- Chapa payment API, test mode; local runs use the built-in mock. No real money.
- OSRM public demo server (`router.project-osrm.org`) for routing, with a haversine fallback.
- Firebase Cloud Messaging; mySMSEthiopia SMS API (log-only provider in local runs).
- OpenStreetMap Nominatim (geocoding in the customer app).

## Data

Synthetic only: seeded pricing catalog and test accounts created by the e2e script (random phone
numbers, fake names). No real personal data.

## Design and tooling

- Design document: *Yene-Chinet — Microservices Architecture Design* (project team, December 2026).
- Patterns: microservices.io (database per service, saga, transactional outbox, idempotent consumer).
- PlantUML (component and CI/CD diagrams), AsyncAPI CLI (contract validation), Docker / Docker Compose.
