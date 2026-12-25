# customer-service

Customer profiles and saved places (design 5.4). Port **3020**, database **customer_db**.

Owns `customers` (one per Identity account with role CUSTOMER, incl. the old `company`
accounts: `companyName`, `tinNumber`), `addresses`, `contacts`, `preferences`
(notifications on/off, preferred drivers).

## Run

```bash
pnpm --filter "@yc/customer-service^..." run build   # shared packages
cd services/customer-service
cp .env.example .env            # adjust values
npx prisma generate
npx prisma migrate deploy       # needs DATABASE_URL
npm run dev                     # or: npm run build && npm start
npm test
```

## API (through the gateway, `/api/v1`)

| Method | Path | Auth |
|---|---|---|
| GET/PATCH | `/customers/me` | Customer |
| GET/POST | `/customers/me/addresses` · PATCH/DELETE `/customers/me/addresses/:id` | Customer |
| POST | `/customers/me/photo/upload-url` · GET/PATCH/PUT/DELETE `/customers/me/photo` | Customer |
| GET/POST | `/customers/me/contacts` · DELETE `/customers/me/contacts/:id` | Customer |
| GET/POST | `/customers/me/preferred-drivers` · DELETE `/customers/me/preferred-drivers/:driverId` | Customer |
| GET | `/admin/customers`, `/admin/customers/:id` | Admin |
| GET | `/internal/customers/:userId`, `/internal/customers?ids=` | Service token |

`PATCH /customers/me` also accepts the old `PATCH /users/me` body
(`{ profile: { fullName, email, preferredLanguage }, address, notificationsEnabled }`).
The old `GET /admin/customers/:id/requests` is now order-service `GET /admin/orders?customerId=`.

## Events

* Consumes `identity.user.registered` (role CUSTOMER) → creates the empty profile (idempotent).
* Publishes `customer.profile_updated { customerId, userId, changedFields }` via the outbox.

## Environment

See `.env.example`. Calls Identity (`IDENTITY_SERVICE_URL`) for phone/name lookups (fail soft).
Profile photos are stored in the private bucket `S3_BUCKET` (default `yc-profile`).
