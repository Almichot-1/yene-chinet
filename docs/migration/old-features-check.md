> **Updated after the audit (2026-12-24).** Fixed since this file was written:
> F-AUTH-17 (identity-service `AuthCleanupService`, hourly), F-MAT-22 / F-JOB-6 (order-service
> `scheduled-fallback` timer: T-30 min re-match of a scheduled order still in NO_DRIVER),
> the five missing notification templates (F-JOB-7, F-MAT-13, F-KYC-7 now deliver),
> the order-service Dockerfile, gateway security headers (old helmet), the driver/vehicle summary on
> the customer's order detail, and signed profile/vehicle image URLs on `GET /drivers/me`.
> Still open: F-DRV-10, F-JOB-8, F-WAL-13, F-UPL-6, F-SCR-2, F-SCR-3, F-SCR-5 (see IMPLEMENTATION_REPORT.md).

# Old features check — new microservices

Read-only audit, 2026-12-24. Source checklist: `work/old-features.md` (236 IDs). New code: `yene-chinet/services/*/src` (controllers read, prefix + method path combined; 307 routes found), `packages/*`, Prisma schemas, BullMQ queues, realtime-gateway, tests. `apps/` was not audited (being edited). Paths are public paths after the gateway strips `/api/v1`; every listed public route matches a rule in `api-gateway/src/routing/route-table.ts`.

Status: PLACED = implemented (route/job/file verified in source). CHANGED = done differently by design. GAP = not implemented.

## Summary

| Section | PLACED | CHANGED | GAP | Total |
|---|---|---|---|---|
| 1. Auth / Identity | 17 | 1 | 1 | 19 |
| 2. Users / Profile | 4 | 2 | 0 | 6 |
| 3. Customer | 3 | 2 | 0 | 5 |
| 4. Driver / Supply | 9 | 1 | 1 | 11 |
| 5. Vehicles | 5 | 1 | 0 | 6 |
| 6. KYC / Documents | 3 | 4 | 0 | 7 |
| 7. Fleet / Organizations | 4 | 3 | 0 | 7 |
| 8. Shipments / Orders | 13 | 5 | 0 | 18 |
| 9. Pricing | 13 | 1 | 0 | 14 |
| 10. Matching / Offers | 14 | 7 | 1 | 22 |
| 11. Trips | 9 | 4 | 0 | 13 |
| 12. Reviews | 5 | 0 | 0 | 5 |
| 13. Payments | 10 | 2 | 0 | 12 |
| 14. Wallet | 11 | 1 | 1 | 13 |
| 15. Notifications | 11 | 0 | 0 | 11 |
| 16. Disputes | 3 | 1 | 0 | 4 |
| 17. Admin | 17 | 1 | 0 | 18 |
| 18. Uploads / Docs / Health | 3 | 3 | 1 | 7 |
| 19. Background jobs | 5 | 5 | 2 | 12 |
| 20. Realtime | 2 | 8 | 0 | 10 |
| 21. Scripts / seed / tests | 1 | 2 | 3 | 6 |
| 22. Data model | 6 | 4 | 0 | 10 |
| **Total** | **168** | **58** | **10** | **236** |

## Defects found in PLACED/CHANGED items

- Notification templates used but never seeded in notification-service (`templates.seed.ts`): `scheduled_reminder` (order-service), `return_trip_suggestion` (matching-service), `kyc_info_requested`, `insurance_expiring`, `insurance_expired` (supply-service). `NotificationsService.send` throws 422 TEMPLATE_NOT_FOUND and the callers swallow it, so these messages are never sent (affects F-KYC-7, F-MAT-13, F-MAT-22, F-JOB-5, F-JOB-7, F-RT-8).
- `services/order-service/Dockerfile` line 22: `ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser && addgroup -S app && adduser -S app -G app`. ENV does not run commands, so the build fails on this line or user `app` is never created and `USER app` fails. The other services use `RUN ... && addgroup ...`.
- Admin settings (F-ADM-12) are stored and audited, but no service consumes `admin.settings_changed`, so changing them has no effect.
- The customer preferred-driver list (F-CUST-4) is never read by matching. The boost uses only `order.preferredDriverId`, which fleet assignment sets.
- Admin login (F-AUTH-13) writes no ADMIN_LOGIN audit row.

## Per-ID results

`ID | STATUS | where (service: METHOD /path or file) | note`

### 1. Auth / Identity

F-AUTH-1 | PLACED | identity: POST /auth/register | Accepts old roles customer/company/driver/fleet_owner (company → CUSTOMER + companyName/tinNumber), sends OTP via notification-service.  
F-AUTH-2 | PLACED | identity: POST /auth/otp/verify | Activates account, returns user + tokens (POST /auth/otp/send re-sends).  
F-AUTH-3 | PLACED | identity: POST /auth/login | Lockout 5 fails/15 min (login_attempts), lastLoginAt set; also POST /auth/login/otp.  
F-AUTH-4 | PLACED | identity: POST /auth/logout | Revokes refresh session + access jti.  
F-AUTH-5 | PLACED | identity: POST /auth/refresh | Rotation with family revoke on reuse.  
F-AUTH-6 | PLACED | identity: POST /auth/forgot-password | Old path kept (README "old features kept"); OTP to phone, also email lookup.  
F-AUTH-7 | PLACED | identity: POST /auth/reset-password | Old body {phone, token, newPassword} kept.  
F-AUTH-8 | PLACED | identity: GET /auth/google/url | Public in gateway.  
F-AUTH-9 | PLACED | identity: POST /auth/google | idToken login.  
F-AUTH-10 | PLACED | identity: GET /auth/google/callback | code in query.  
F-AUTH-11 | PLACED | identity: POST /auth/google/callback | code in body.  
F-AUTH-12 | PLACED | identity: POST /auth/google/verify-phone | pendingToken + phone + OTP.  
F-AUTH-13 | CHANGED | identity: POST /auth/login (email + password) | No separate /admin/auth/login; staff log in through the unified login (8+ char password). The old ADMIN_LOGIN audit row is NOT written: identity publishes no login event and admin-service audit only stores events.  
F-AUTH-14 | PLACED | identity: POST /auth/logout | Same endpoint for staff.  
F-AUTH-15 | PLACED | identity: modules/auth/otp.service.ts + notifier.ts | 6-digit HMAC-stored OTP, 5 min TTL, 5 tries, OTP_BYPASS_CODE dev flag; SMS through notification-service (mySMSEthiopia provider, otp_code template).  
F-AUTH-16 | PLACED | api-gateway: middleware/rate-limiter.ts (buckets auth/payments/default) + identity otp.service (1/min, 5/h) + login lockout | Per-endpoint limits (refresh, reset) share the gateway `auth` bucket.  
F-AUTH-17 | GAP | — | No job or code in identity-service deletes expired sessions, OTP codes or login_attempts (only expiry checks on read). No README mention.  
F-AUTH-18 | PLACED | identity: common/phone.ts (normalizeEthiopianPhone, assertPin, assertStaffPassword); SELF_SIGNUP_ROLES in auth.dto.ts | 4-digit PIN rule kept for app users; admin roles not self-assignable.  
F-AUTH-19 | PLACED | packages/auth-kit (AuthGuard, @Roles, @Public, @InternalOr) + api-gateway gateway.middleware (RS256 check, /internal/users/:id/validate) | DB token lookup replaced by JWT + account-active check.  

### 2. Users / Profile

F-USER-1 | PLACED | identity: GET /users/me (+ customer: GET /customers/me for address/notificationsEnabled) | Profile split between identity and customer-service.  
F-USER-2 | CHANGED | customer: PATCH /customers/me (accepts old PATCH /users/me body); supply: PATCH /drivers/me (preferredLanguage); notification: PATCH /notifications/me/preferences | No PATCH /users/me; split per owning service.  
F-USER-3 | PLACED | customer: GET /customers/me/photo | Customers only; drivers read profilePhotoKey via GET /drivers/me.  
F-USER-4 | PLACED | customer: PUT|PATCH /customers/me/photo (+ POST /customers/me/photo/upload-url) | Takes a storage fileKey, not an external URL. Drivers: PATCH /drivers/me {profilePhotoKey}.  
F-USER-5 | PLACED | customer: DELETE /customers/me/photo | Customers only.  
F-USER-6 | CHANGED | customer: POST /customers/me/photo/upload-url; supply: POST /drivers/me/documents/upload-url | Dead multipart endpoint replaced by pre-signed uploads (storage-kit).  

### 3. Customer

F-CUST-1 | PLACED | customer: events/consumers/identity.consumer.ts (identity.user.registered, role CUSTOMER) | Idempotent; carries companyName/tinNumber.  
F-CUST-2 | CHANGED | customer: GET|POST /customers/me/addresses, PATCH|DELETE /customers/me/addresses/:id | Single user Location became a list of saved addresses + defaultAddress; PATCH /customers/me still accepts `address`.  
F-CUST-3 | CHANGED | identity register role=company → CUSTOMER; customer: customers.companyName/tinNumber, GET /admin/customers?company=true | No separate company role/CompanyProfile table (README).  
F-CUST-4 | PLACED | customer: GET|POST /customers/me/preferred-drivers, DELETE /customers/me/preferred-drivers/:driverId | Stored in preferences.preferred_driver_ids. Note: matching's preferred-driver boost only reads order.preferredDriverId (set by fleet assignment); the customer list is never read by matching.  
F-CUST-5 | PLACED | Backend APIs for every customer-app screen exist (auth, /orders, /quotes, /drivers/nearby, /offers/orders/:id/eligible-drivers|select-driver, /payments/checkout, /orders/:id/track|confirm-delivery|contract, /reviews, /disputes, /notifications) | apps/ not audited (being edited). Nominatim location picker is client-side.  

### 4. Driver / Supply

F-DRV-1 | CHANGED | supply: driver row from identity.user.registered (events/consumers/supply.consumer.ts) + PATCH /drivers/me (nationalIdNumber, licenseNumber) + POST /drivers/me/documents(/upload-url) | No POST /drivers/register; docs are file keys feeding KYC cases.  
F-DRV-2 | PLACED | supply: GET /drivers/me  
F-DRV-3 | PLACED | supply: PATCH /drivers/me | activeVehicleId, licence, languages/preferredLanguage, profilePhotoKey.  
F-DRV-4 | PLACED | supply: POST /drivers/me/online, POST /drivers/me/offline | Redis GEO + status TTL.  
F-DRV-5 | PLACED | supply: GET /drivers/online-count  
F-DRV-6 | PLACED | supply: GET /drivers/nearby?lat&lng&radiusKm | radius max 50, default 10.  
F-DRV-7 | PLACED | supply: GET /drivers/me/eligibility  
F-DRV-8 | PLACED | supply: modules/driver/eligibility.ts + kyc.service (approval updates driver/vehicle in same transaction) | Exposed as GET /internal/drivers/eligible.  
F-DRV-9 | PLACED | supply: drivers table (rating_avg/count, accepted_jobs, total_offered_jobs, completed/cancelled_trips, penalty_balance_santim, active_dispute, insurance_expiry); cancelledRecently in matching driver_scores  
F-DRV-10 | GAP | — | No RouteHistory table or route-familiarity logic in any service (grep routeHistory/familiar: none); matching scoring dropped the factor (distance/rating/completed/vehicleFit/idle only).  
F-DRV-11 | PLACED | Backend APIs exist (supply /drivers/me/*, /offers, /trips/*, /trips/:id/uploads, /wallet/me/*, /disputes, /notifications, /drivers/me language) | apps/ not audited. GPS broadcast is now REST (POST /drivers/me/location, POST /trips/:id/location).  

### 5. Vehicles

F-VEH-1 | PLACED | supply: POST /drivers/me/vehicles | Registration/ownership/insurance file keys open KYC cases.  
F-VEH-2 | PLACED | supply: GET /drivers/me/vehicles  
F-VEH-3 | CHANGED | supply: GET /drivers/me/vehicles (list); admin GET /admin/vehicles/:id; GET /internal/vehicles/:id | No driver-facing get-by-id route.  
F-VEH-4 | PLACED | supply: PATCH /drivers/me/vehicles/:id; PATCH /admin/vehicles/:id/status | No delete route (old had none either).  
F-VEH-5 | PLACED | supply: common/enums.ts VEHICLE_TYPES, VEHICLE_STATUSES | Upper-case values; category→type map kept.  
F-VEH-6 | PLACED | supply: eligibility.ts vehicleFits (ported evaluateVehicleCompatibility); matching scoring vehicleFit  

### 6. KYC / Documents

F-KYC-1 | PLACED | supply: driver_documents + kyc_documents/kyc_cases (prisma) | PENDING/APPROVED/REJECTED/EXPIRED, rejectionReason, FRONT/BACK/SINGLE.  
F-KYC-2 | PLACED | supply: driver_documents with vehicleId (VEHICLE_REGISTRATION/OWNERSHIP/INSPECTION/INSURANCE, issuedAt/expiresAt)  
F-KYC-3 | CHANGED | supply: GET /admin/kyc/cases?status&type (+ raw GET /admin/documents) | Review is per KYC case, not per document.  
F-KYC-4 | CHANGED | supply: POST /admin/kyc/cases/:id/approve | reject | request_info | Append-only decisions; eligibility updated in same tx; supply.kyc_* events audited by admin-service.  
F-KYC-5 | CHANGED | supply: GET /admin/kyc/cases?type=VEHICLE_* (+ GET /admin/documents)  
F-KYC-6 | CHANGED | supply: POST /admin/kyc/cases/:id/approve {expiresAt} | reject {reasonCode}  
F-KYC-7 | PLACED | supply: modules/kyc/insurance.queue.ts (BullMQ insurance-expiry-sweep daily 03:00 + insurance-expiry-reminder) | Defect: notify keys insurance_expiring / insurance_expired are not seeded in notification-service → sends fail (422, swallowed).  

### 7. Fleet / Organizations

F-FLT-1 | PLACED | fleet: organizations, org_members, org_invites, org_drivers, org_trucks (prisma)  
F-FLT-2 | CHANGED | fleet: POST /fleet/orgs/me/assignments | Claim + assign merged into one assignment (README).  
F-FLT-3 | PLACED | fleet: POST /fleet/orgs/me/assignments → order: POST /internal/orders/:id/assign  
F-FLT-4 | CHANGED | matching: GET /admin/matching/metrics (admin); fleet: GET /fleet/orgs/me/analytics (fleet owner) | Split per audience.  
F-FLT-5 | PLACED | fleet: GET /admin/orgs, GET /admin/orgs/:id | + POST /admin/orgs/:id/verify.  
F-FLT-6 | CHANGED | customer: GET /admin/customers?company=true (or type=company)  
F-FLT-7 | PLACED | Backend: fleet /fleet/orgs/me/{overview,drivers,trucks,assignments,analytics}, order GET /fleet/orgs/:orgId/orders, trip GET /fleet/orgs/:orgId/trips | apps/fleet-web not audited.  

### 8. Shipments / Orders

F-ORD-1 | PLACED | order: POST /orders | Idempotency-Key required; scheduled min hours (SCHEDULED_MIN_HOURS), engine or legacy price.  
F-ORD-2 | CHANGED | order: POST /quotes (no items → legacy formula, modules/pricing/engine/legacy.ts) | No /estimate-price path.  
F-ORD-3 | PLACED | order: GET /orders/active-count  
F-ORD-4 | PLACED | order: GET /orders?status= (incl. active, comma lists)  
F-ORD-5 | PLACED | order: GET /orders/:id  
F-ORD-6 | PLACED | order: GET /orders/:id/track  
F-ORD-7 | PLACED | order: POST /orders/:id/confirm-delivery → trip POST /internal/trips/:id/confirmations | trip.delivered → payment payout, contract regenerated, realtime + notification.  
F-ORD-8 | CHANGED | trip: POST /reviews | Rating moved to reviews (README).  
F-ORD-9 | PLACED | order: GET /orders/:id/contract | Signed URL.  
F-ORD-10 | CHANGED | order: GET /orders/:id/contract | Single signed-URL endpoint replaces both contract paths.  
F-ORD-11 | PLACED | order: POST /orders/:id/cancel | Paid → REFUND_PENDING; order.cancelled makes matching cancel offers.  
F-ORD-12 | PLACED | order: GET /admin/orders  
F-ORD-13 | PLACED | order: GET /admin/orders/:id | Adds trip + matching run (via /internal/matching/runs/:orderId).  
F-ORD-14 | PLACED | order: POST /admin/orders/:id/cancel  
F-ORD-15 | CHANGED | order: GET /admin/orders?customerId=  
F-ORD-16 | CHANGED | order: modules/order/order-state.machine.ts | Design statuses (DRAFT…COMPLETED); old→new map in README; scheduleType kept.  
F-ORD-17 | PLACED | order: order_photos + POST /orders/photos/upload-url  
F-ORD-18 | PLACED | order: order_items | santim fields.  

### 9. Pricing

F-PRC-1 | PLACED | order: GET /pricing/catalog | Public; Redis key order:catalog:published.  
F-PRC-2 | PLACED | order: POST /quotes  
F-PRC-3 | PLACED | order: GET /admin/pricing/catalog  
F-PRC-4 | PLACED | order: GET|POST /admin/pricing/vehicles, PATCH|DELETE /admin/pricing/vehicles/:id  
F-PRC-5 | PLACED | order: GET|POST /admin/pricing/units, PATCH|DELETE /admin/pricing/units/:id  
F-PRC-6 | PLACED | order: GET|POST /admin/pricing/materials, PATCH|DELETE /admin/pricing/materials/:id  
F-PRC-7 | PLACED | order: GET|POST /admin/pricing/rates, PATCH|DELETE /admin/pricing/rates/:id  
F-PRC-8 | PLACED | order: GET|POST|PATCH /admin/pricing/trip-rules | Stored as tax_rules/platform_fee_rules/surcharges.  
F-PRC-9 | PLACED | order: POST /admin/pricing/preview | Prices against draft.  
F-PRC-10 | PLACED | order: GET|POST /admin/pricing/versions, POST /admin/pricing/versions/:id/publish (+ POST /admin/pricing/rates/publish)  
F-PRC-11 | PLACED | order: GET /admin/pricing/audit | price_audit.  
F-PRC-12 | PLACED | order: GET /admin/pricing/market-performance | optimal/fair/needs_calibration.  
F-PRC-13 | PLACED | order: modules/pricing/engine/rate-resolver.ts, capacity.ts | BLOCK/WARN/OFF kept.  
F-PRC-14 | CHANGED | order: modules/pricing/pricing.seed.ts (on start when SEED_PRICING=true) | No npm seed script; seeds + publishes v1.  

### 10. Matching / Offers

F-MAT-1 | CHANGED | matching: events/consumers/matching.consumer.ts (order.matching_requested → engine.startFromRequest) | Started by order saga after payment.succeeded, not by a REST call.  
F-MAT-2 | PLACED | matching: GET /offers/orders/:orderId/status | + GET /internal/matching/runs/:orderId.  
F-MAT-3 | CHANGED | matching: GET /admin/matching/runs/:orderId (offer_attempts) | Admin-only view of candidates.  
F-MAT-4 | PLACED | matching: POST /offers/orders/:orderId/select-driver  
F-MAT-5 | PLACED | matching: GET /offers/orders/:orderId/eligible-drivers  
F-MAT-6 | PLACED | matching: GET /offers?status&page&limit (+ GET /offers/me active)  
F-MAT-7 | PLACED | matching: GET /offers/:id | Driver, order owner, admin.  
F-MAT-8 | PLACED | matching: POST /offers/:id/accept | Idempotency-Key, Redis lock + partial unique index; matching.offer_accepted → order ASSIGNED → trip.  
F-MAT-9 | PLACED | matching: POST /offers/:id/reject  
F-MAT-10 | CHANGED | matching: modules/matching/engine.ts, scoring.ts, match-config.ts | Design algorithm: radii 5/10/20 (configurable), 5 factors; fairness cap/cooldown/penalties kept; route familiarity, vehicle age, travel-time and reliability factors dropped.  
F-MAT-11 | PLACED | supply: presence.service.ts (GEO drivers:online:<city>, 90 s TTL, sweep); matching: OsrmTravelTimeAdapter (OSRM + haversine fallback)  
F-MAT-12 | PLACED | matching: surge.service.ts + job surge-detect; GET|POST /admin/matching/surge  
F-MAT-13 | PLACED | matching: engine.suggestReturnTrips (on trip.delivered) | Defect: template return_trip_suggestion not seeded in notification-service → suggestion never delivered.  
F-MAT-14 | PLACED | matching: GET /admin/matching/metrics (admin-matching.service.metrics), fairness flagging in redis.adapters.ts  
F-MAT-15 | PLACED | matching: consumer trip.delivered → engine.onTripDelivered | Stats/return trip; no route history (see F-DRV-10).  
F-MAT-16 | PLACED | matching: consumer trip.cancelled → onTripCancelled (penalty); order saga ASSIGNED → SEARCHING re-match  
F-MAT-17 | CHANGED | matching: consumers review.created, rating.updated | Event intake instead of POST /internal/events/score.  
F-MAT-18 | CHANGED | matching: BullMQ matching.offers/expire-due + matching.maintenance/sweep-expired | No internal REST.  
F-MAT-19 | CHANGED | matching: /health/live, /health/ready, /metrics (packages/observability); GET /internal/matching/runs/:orderId | Start is event-driven.  
F-MAT-20 | PLACED | matching: GET /admin/matching/match-logs  
F-MAT-21 | CHANGED | matching: prisma Offer.status PENDING|ACCEPTED|REJECTED|EXPIRED|CANCELLED; MatchRun.status | Design statuses.  
F-MAT-22 | GAP | partial: order-service order-timers scheduled-reminder (T-24h) | Emergency fallback at T-30 min and overdue check not built; order README defers them to matching-service, which stores preferredDate but never uses it (scheduled orders match immediately). The T-24h reminder exists but its template scheduled_reminder is not seeded.  

### 11. Trips

F-TRP-1 | PLACED | trip: GET /trips/me?status=  
F-TRP-2 | PLACED | trip: GET /trips/:id  
F-TRP-3 | PLACED | trip: GET /trips/:id/location  
F-TRP-4 | PLACED | trip: GET /trips/:id/route | modules/tracking/route.ts.  
F-TRP-5 | CHANGED | trip: POST /trips/:id/arrive-pickup, /pickup, /arrive-dropoff, /deliver, /cancel | No PATCH /trips/:id/status; customer confirmation + auto-confirm gate PICKED_UP/DELIVERED.  
F-TRP-6 | PLACED | trip: GET /trips/:id/photos | trip_proofs.  
F-TRP-7 | PLACED | trip: POST|PATCH /trips/:id/activate | Not earlier than 30 min before pickup.  
F-TRP-8 | PLACED | trip: POST /trips/:id/pickup | photoIds.  
F-TRP-9 | PLACED | trip: POST /trips/:id/deliver  
F-TRP-10 | CHANGED | trip: POST /trips/:id/uploads | Per-trip pre-signed PUT, not a global upload-url.  
F-TRP-11 | CHANGED | admin: POST /disputes {tripId|orderId} | 48 h window (410), duplicate open 409.  
F-TRP-12 | PLACED | trip: GET /admin/trips, GET /admin/trips/:id  
F-TRP-13 | CHANGED | trip: modules/trip/trip-state.machine.ts | Design lifecycle; old values mapped.  

### 12. Reviews

F-REV-1 | PLACED | trip: POST /reviews | DELIVERED or COMPLETED.  
F-REV-2 | PLACED | trip: GET /reviews/user/:userId/summary | + GET /reviews/driver/:id.  
F-REV-3 | PLACED | trip: GET /reviews/user/:userId  
F-REV-4 | PLACED | trip: GET /reviews/trip/:tripId  
F-REV-5 | PLACED | trip: rating.updated event → supply + matching consumers  

### 13. Payments

F-PAY-1 | PLACED | payment: POST /payments/checkout (and order POST /orders/:id/checkout → /internal/payments/checkout) | Amount from order snapshot.  
F-PAY-2 | PLACED | payment: GET /payments/pending-count  
F-PAY-3 | PLACED | payment: GET /payments/verify?tx_ref= (+ POST /payments/:id/verify)  
F-PAY-4 | PLACED | payment: GET /payments/by-order/:orderId  
F-PAY-5 | PLACED | payment: GET /payments/callback | Public in gateway.  
F-PAY-6 | PLACED | payment: POST /payments/webhooks/chapa | Raw body + HMAC; late payment on cancelled order refunded via saga.  
F-PAY-7 | PLACED | payment: POST /payments/:id/refund | Internal or ADMIN.  
F-PAY-8 | PLACED | payment: reconciliation.service.ts (BullMQ refund-reconcile every N min, daily-reconciliation)  
F-PAY-9 | PLACED | payment: GET /admin/payments  
F-PAY-10 | PLACED | payment: POST /admin/payments/:id/sync  
F-PAY-11 | CHANGED | order: order-saga.service.ts (payment.succeeded → SEARCHING) | Escrow hold check replaced by saga.  
F-PAY-12 | CHANGED | payment: Payment statuses (PENDING/SUCCEEDED/FAILED/REFUNDED…) | Design values.  

### 14. Wallet

F-WAL-1 | PLACED | payment: settlement.service.ts (consumes trip.delivered) | Ledger posting idempotent per business reference.  
F-WAL-2 | PLACED | payment: GET /wallet/me/summary | today/week/month.  
F-WAL-3 | PLACED | payment: GET /wallet/me  
F-WAL-4 | PLACED | payment: GET /wallet/me/transactions  
F-WAL-5 | PLACED | payment: GET /wallet/me/withdrawals  
F-WAL-6 | PLACED | payment: POST /wallet/me/withdrawals  
F-WAL-7 | PLACED | payment: GET /admin/wallets  
F-WAL-8 | PLACED | payment: POST /admin/wallets/:userId/adjust, POST /admin/ledger/adjustment  
F-WAL-9 | PLACED | payment: GET /admin/transactions  
F-WAL-10 | PLACED | payment: GET /admin/withdrawals  
F-WAL-11 | PLACED | payment: PATCH /admin/withdrawals/:id, POST /admin/withdrawals/:id/approve|reject  
F-WAL-12 | CHANGED | payment: double-entry ledger (ledger_accounts/transactions/entries)  
F-WAL-13 | GAP | — | No scripts in payment-service (package.json has none, no scripts/ dir). Nightly balance-rebuild job is not a backfill.  

### 15. Notifications

F-NOT-1 | PLACED | notification: GET /notifications/me | meta.unreadCount.  
F-NOT-2 | PLACED | notification: GET /notifications/me/unread-count  
F-NOT-3 | PLACED | notification: POST /notifications/me/:id/read  
F-NOT-4 | PLACED | notification: POST /notifications/me/read-all  
F-NOT-5 | PLACED | notification: POST /notifications/me/delete  
F-NOT-6 | PLACED | notification: DELETE /notifications/me/:id  
F-NOT-7 | PLACED | notification: POST /notifications/devices  
F-NOT-8 | PLACED | notification: POST /notifications/devices/unregister (+ DELETE /notifications/devices/:token)  
F-NOT-9 | PLACED | notification: notifications.service.ts, templates (legacy-locales en/am/om/ti), delivery queue  
F-NOT-10 | PLACED | notification: POST /admin/notifications/send (+ /broadcast) | Broadcast by city → 422 (README).  
F-NOT-11 | PLACED | notification: events.consumer.ts (matching.offer_created → offer_new; order.assigned → driver_assigned/job_assigned)  

### 16. Disputes

F-DSP-1 | PLACED | admin: POST /disputes | Customer or driver; old reasons; 48 h window.  
F-DSP-2 | PLACED | admin: GET /admin/disputes  
F-DSP-3 | PLACED | admin: PATCH /admin/disputes/:id (legacy) + POST /admin/disputes/:id/resolve|assign|escalate  
F-DSP-4 | CHANGED | admin: dispute.policy.ts | Statuses OPEN/ASSIGNED/ESCALATED/RESOLVED/CLOSED; openedBy attribution kept.  

### 17. Admin

F-ADM-1 | PLACED | admin: GET /admin/users | Via identity /internal/users.  
F-ADM-2 | PLACED | admin: GET /admin/users/:id | Profiles + org + dispute count; wallet NOT included (use GET /admin/wallets).  
F-ADM-3 | PLACED | identity: PATCH /admin/users/:id/status (+ POST /admin/users/:id/suspend)  
F-ADM-4 | PLACED | customer: GET /admin/customers  
F-ADM-5 | PLACED | supply: GET /admin/drivers  
F-ADM-6 | PLACED | supply: GET /admin/drivers/:id  
F-ADM-7 | PLACED | supply: PATCH /admin/drivers/:id  
F-ADM-8 | PLACED | supply: GET /admin/drivers/:id/analytics  
F-ADM-9 | PLACED | supply: GET /admin/vehicles, GET /admin/vehicles/:id, PATCH /admin/vehicles/:id/status  
F-ADM-10 | PLACED | admin: GET /admin/analytics/overview (+ GET /admin/dashboard/summary)  
F-ADM-11 | PLACED | admin: GET /admin/analytics/revenue  
F-ADM-12 | PLACED | admin: GET|PUT|PATCH /admin/settings | Super Admin. Note: admin.settings_changed is consumed by no service, so fee %/radius/penalty/OTP expiry do not affect behaviour.  
F-ADM-13 | PLACED | admin: POST /admin/exports, GET /admin/exports/:id (GET /admin/exports/:entity still streams CSV)  
F-ADM-14 | PLACED | admin: GET /admin/audit-logs  
F-ADM-15 | PLACED | admin: GET /admin/fleet/live (+ GET /admin/dispatch/map)  
F-ADM-16 | PLACED | admin: GET /admin/ws/fleet | Returns realtime-gateway connection info.  
F-ADM-17 | PLACED | Backend admin endpoints exist for all listed screens | apps/admin-web not audited.  
F-ADM-18 | CHANGED | identity: modules/admin-users/bootstrap.service.ts (SEED_ADMIN_* env on start)  

### 18. Uploads / Docs / Health

F-UPL-1 | CHANGED | pre-signed uploads per owner: customer /customers/me/photo/upload-url, supply /drivers/me/documents/upload-url, order /orders/photos/upload-url, trip /trips/:id/uploads, admin /disputes/uploads | No /uploads/image proxy; trip sniffs image bytes.  
F-UPL-2 | PLACED | packages/storage-kit  
F-UPL-3 | PLACED | order: modules/order/contract.service.ts (generateInBackground on create, confirm, trip.delivered) | puppeteer-core + system Chromium.  
F-UPL-4 | CHANGED | order: GET /orders/:id/contract (signed URL) | No /contracts static route.  
F-UPL-5 | PLACED | packages/observability: GET /health/live, /health/ready, /metrics in all 12 services  
F-UPL-6 | GAP | — | Only static openapi.yaml per service; no Scalar/Swagger/JSON docs route anywhere (grep Swagger/scalar/docs: none).  
F-UPL-7 | CHANGED | api-gateway main.ts (CORS, trust proxy 1, body limit); zod pipes per service; ApiError format in packages/contracts | helmet CSP and XSS sanitizer not ported.  

### 19. Background jobs

F-JOB-1 | CHANGED | matching: consumer order.matching_requested + queue matching.offers/next-batch (engine.runBatch)  
F-JOB-2 | CHANGED | matching: matching.offers/expire-due (per batch delay) | Wait-for-response merged into batch expiry.  
F-JOB-3 | PLACED | matching: matching.offers/expire-due + matching.maintenance/sweep-expired (15 s)  
F-JOB-4 | CHANGED | matching: sweep-expired | No CANDIDATE offer state, so nothing to withdraw.  
F-JOB-5 | PLACED | supply: queue for KYC insurance-expiry-sweep (daily) | See F-KYC-7 template defect.  
F-JOB-6 | GAP | — | No scheduled emergency fallback match (see F-MAT-22).  
F-JOB-7 | CHANGED | order: queue order.timeouts scheduled-reminder (+ DB sweep) | Moved to order-service. Defect: template scheduled_reminder not seeded → reminder never sent.  
F-JOB-8 | GAP | — | No schedule overdue check (order README leaves it to matching; not built).  
F-JOB-9 | PLACED | matching: matching.maintenance/surge-detect  
F-JOB-10 | PLACED | payment: refund-reconcile repeatable job  
F-JOB-11 | PLACED | matching: matching.maintenance/clear-cancelled-recent (1 h)  
F-JOB-12 | CHANGED | notification queue notification.deliveries + dead_letters; trip trip.timers/persist-locations; matching matching.dlq; admin snapshot scheduler  

### 20. Realtime

F-RT-1 | PLACED | realtime-gateway: socket.server.ts authenticate (auth.token or Bearer) + `connected` ack  
F-RT-2 | CHANGED | realtime-gateway: rooms.ts autoRooms (user/driver/dispatch/org) + subscribe.order/unsubscribe.order | No free join/leave.  
F-RT-3 | CHANGED | trip: POST /trips/:id/location; supply: POST /drivers/me/location | Out: trip.location to order:/dispatch. Idle-driver positions are not pushed to dispatch (only online/offline).  
F-RT-4 | CHANGED | supply: POST /drivers/me/online|offline → supply.driver_online/offline → dispatch.driver, fleet.driver.status  
F-RT-5 | CHANGED | matching → realtime offer.new / offer.cancelled (driver room)  
F-RT-6 | CHANGED | realtime event-mapping: order.assigned → trip.assigned / order.status  
F-RT-7 | CHANGED | trip.status / order.status  
F-RT-8 | CHANGED | order.status (SEARCHING, NO_DRIVER), offer.new, trip.status (trip.started), notification.new | emergency:notify has no equivalent; scheduled:reminder only via notification (template missing).  
F-RT-9 | CHANGED | realtime `dispatch` room (dispatch.driver, order.created, trip.status, trip.location) | No /admin-ws namespace; matching:run_event not emitted.  
F-RT-10 | PLACED | supply: presence.service.ts sweep (90 s)  

### 21. Scripts / seed / tests

F-SCR-1 | CHANGED | identity bootstrap.service.ts (SEED_ADMIN_*), order pricing.seed.ts (SEED_PRICING) | Seed on start, no `prisma db seed`.  
F-SCR-2 | GAP | — | No dev scripts (seed drivers, simulate, verify-matching) in any service or infra.  
F-SCR-3 | GAP | — | No repair-stuck-assignment or backfill-wallet-credits scripts.  
F-SCR-4 | CHANGED | services/*/test/unit (pricing-engine, capacity-resolver, legacy, dispute.policy/service, eligibility, presence, route, review, engine, settlement, …) | Partial port. No counterparts for: customer-confirm, myTrips.filter, trustProxy, presignedUpload/upload, validationWriteback, docs, admin back-office (users/analytics/fleet-live/finance). test/contract dirs are empty.  
F-SCR-5 | GAP | — | No run-api-tests.sh or Postman collections; docs/ holds only CONVENTIONS.md (openapi.yaml per service instead).  
F-SCR-6 | PLACED | services/*/Dockerfile (node:20-alpine, non-root, migrate on start), docker-compose.yml (postgres, redis, redpanda, minio, mailpit) | Defect: order-service Dockerfile line 22 is `ENV PUPPETEER_EXECUTABLE_PATH=... && addgroup -S app && adduser ...` — ENV is not RUN, so the build errors / user `app` is never created.  

### 22. Data model

F-DATA-1 | PLACED | identity: Account, Credential, Session, OtpCode, LoginAttempt  
F-DATA-2 | CHANGED | customer: Customer (company fields), Address, Contact, Preference (preferred_driver_ids) | No CompanyProfile/PreferredDriver tables.  
F-DATA-3 | CHANGED | supply: Driver, Vehicle, DriverDocument, Kyc* | RouteHistory not ported anywhere (see F-DRV-10).  
F-DATA-4 | PLACED | fleet: Organization, OrgMember (+ OrgDriver, OrgTruck, ShipmentAssignment)  
F-DATA-5 | PLACED | order: Order, OrderItem, OrderPhoto, contract_key, VehicleCategory, Unit, MaterialCategory, Material, RateCard, RateTier, TaxRule/PlatformFeeRule/Surcharge, CatalogVersion, PriceAudit | Mapping table in README.  
F-DATA-6 | CHANGED | matching: MatchRun, Offer, OfferAttempt (MatchLog)  
F-DATA-7 | PLACED | trip: Trip, TripProof (TripPhoto), Review  
F-DATA-8 | CHANGED | payment: Payment, Wallet, Ledger*, Withdrawal (integer santim) | Transaction → ledger entries.  
F-DATA-9 | PLACED | notification: Message, DeviceToken  
F-DATA-10 | PLACED | admin: Dispute, AuditLog, SystemSetting  
