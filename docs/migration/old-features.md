# Old Yene-Chinet features — migration checklist

Source: `work/Yene-chinet-backend-main` (Express 5 + Prisma monolith, base `/api/v1`) and `work/Yene-chinet-front_-end-main` (mobile_customer, mobile_driver, web_admin, web_fleet).
Tick each line when the feature exists in the new monorepo, or mark it `GAP:` with where it was kept.
"new owner" is a guess based on design §8.2. Paths are under `/api/v1` unless noted.

## 1. Auth / Identity
- [ ] F-AUTH-1 Register (phone, password, fullName, role customer|driver|company|fleet_owner, companyName, tinNumber, email), sends OTP — old: POST /auth/register (auth.service:register) — new owner: identity-service POST /auth/register
- [ ] F-AUTH-2 Verify registration OTP, activate account, return user+tokens — old: POST /auth/verify-otp — new owner: identity-service POST /auth/otp/verify
- [ ] F-AUTH-3 Phone + password login (lockout, lastLoginAt) — old: POST /auth/login — new owner: identity-service POST /auth/login
- [ ] F-AUTH-4 Logout (revoke refresh token) — old: POST /auth/logout — new owner: identity-service POST /auth/logout
- [ ] F-AUTH-5 Refresh tokens (rotation) — old: POST /auth/refresh-tokens — new owner: identity-service POST /auth/refresh
- [ ] F-AUTH-6 Forgot password (OTP to phone) — old: POST /auth/forgot-password — new owner: identity-service POST /auth/password/forgot (GAP: not in design)
- [ ] F-AUTH-7 Reset password with OTP — old: POST /auth/reset-password — new owner: identity-service POST /auth/password/reset (GAP: not in design)
- [ ] F-AUTH-8 Google OAuth URL — old: GET /auth/google/url — new owner: identity-service GET /auth/google/url
- [ ] F-AUTH-9 Google login with idToken — old: POST /auth/google — new owner: identity-service POST /auth/google
- [ ] F-AUTH-10 Google OAuth callback (code in query) — old: GET /auth/google/callback — new owner: identity-service
- [ ] F-AUTH-11 Google OAuth callback (code in body) — old: POST /auth/google/callback — new owner: identity-service
- [ ] F-AUTH-12 Google login phone verification OTP — old: POST /auth/google/verify-phone — new owner: identity-service
- [ ] F-AUTH-13 Admin login (email + password, audit ADMIN_LOGIN) — old: POST /admin/auth/login (admin.service:adminLogin) — new owner: identity-service POST /auth/login (admin role) + admin-service audit
- [ ] F-AUTH-14 Admin logout — old: POST /admin/auth/logout — new owner: identity-service POST /auth/logout
- [ ] F-AUTH-15 OTP via mySMSEthiopia, OTP hashing/TTL/max attempts, dev OTP bypass flag — old: auth.service:sendPhoneVerificationOtp, utils/auth.helper — new owner: identity-service (SMS via notification-service or a direct provider)
- [ ] F-AUTH-16 Rate limits: OTP, login, refresh, password reset, global — old: middlewares/rateLimiter — new owner: api-gateway
- [ ] F-AUTH-17 Cleanup of expired tokens and OTPs — old: auth.service:cleanupExpiredAuthArtifacts, token.service:removeExpiredTokens — new owner: identity-service job
- [ ] F-AUTH-18 Ethiopian phone normalization, strong password rule, admin role not self-assignable — old: utils/auth.helper — new owner: identity-service
- [ ] F-AUTH-19 Auth middleware (Bearer check + DB token lookup + user check) and authorizeRoles/requireAdminRole — old: middlewares/auth — new owner: packages/auth-kit + api-gateway

## 2. Users / Profile
- [ ] F-USER-1 Get current user (profile, address, notificationsEnabled) — old: GET /users/me — new owner: identity-service GET /users/me (+ customer-service GET /customers/me)
- [ ] F-USER-2 Update current user (email, address, notificationsEnabled, preferredLanguage) — old: PATCH /users/me — new owner: customer-service PATCH /customers/me / supply PATCH /drivers/me
- [ ] F-USER-3 Get profile picture — old: GET /users/me/profile-picture — new owner: customer-service / identity
- [ ] F-USER-4 Set profile picture URL — old: PATCH /users/me/profile-picture — new owner: customer-service PATCH /customers/me (photo)
- [ ] F-USER-5 Remove profile picture — old: DELETE /users/me/profile-picture — new owner: customer-service
- [ ] F-USER-6 (Postman only) POST /users/me/profile-picture multipart — not in routes; the driver app calls it but never uses the result — new owner: storage-kit presign (GAP: dead endpoint)

## 3. Customer
- [ ] F-CUST-1 CustomerProfile (companyName, preferredLanguage, defaultLocation) created on register — old: auth.service:register — new owner: customer-service (consumes identity.user.registered)
- [ ] F-CUST-2 User address (single Location linked to the user) — old: User.addressId, PATCH /users/me — new owner: customer-service /customers/me/addresses
- [ ] F-CUST-3 Company account role and CompanyProfile (companyName, tinNumber) — old: role `company` — new owner: customer-service (GAP: `company` role not in design; map to CUSTOMER plus a company profile)
- [ ] F-CUST-4 Preferred drivers (customer ↔ driver) — old: PreferredDriver model, used in matching — new owner: customer-service preferences or matching (GAP)
- [ ] F-CUST-5 Customer app: signup (customer|company), OTP, login, forgot/reset, home with active/online/pending counts, cargo request + price estimate, location picker (Nominatim), driver map (nearby), driver selection, payment WebView, waiting/scheduled screens, active trip with live map, confirm receipt, ratings, disputes, history, contract PDF viewer, notifications, profile — new owner: apps/customer-app

## 4. Driver / Supply
- [ ] F-DRV-1 Driver registration (nationalIdNumber, licenseNumber, org, activeVehicle, ID/licence front+back doc URLs) — old: POST /drivers/register (driver.service:registerDriver) — new owner: supply-service POST /drivers/me + POST /drivers/me/documents
- [ ] F-DRV-2 Get driver profile + documents — old: GET /drivers/me — new owner: supply-service GET /drivers/me
- [ ] F-DRV-3 Update driver profile (activeVehicleId, licence, language) — old: PATCH /drivers/me — new owner: supply-service PATCH /drivers/me
- [ ] F-DRV-4 Online/offline toggle — old: PATCH /drivers/me/status — new owner: supply-service POST /drivers/me/online | /offline
- [ ] F-DRV-5 Online driver count — old: GET /drivers/online-count — new owner: supply-service (GAP: public count path)
- [ ] F-DRV-6 Nearby drivers for the customer map (lat, lng, radiusKm) — old: GET /drivers/nearby — new owner: supply-service GET /drivers/nearby (GAP)
- [ ] F-DRV-7 Driver eligibility status — old: GET /drivers/me/eligibility (driver.service:getDriverEligibilityStatus) — new owner: supply-service
- [ ] F-DRV-8 Eligibility sync rule (verified + approved national_id and licence + vehicle insurance and ownership/registration/inspection) — old: driver.service:syncDriverEligibility — new owner: supply-service kyc → driver (same DB transaction)
- [ ] F-DRV-9 Driver stats: rating avg/count, accepted/offered/completed/cancelled jobs, penaltyBalance, cancelledRecently, activeDispute, insuranceExpiry — old: DriverProfile — new owner: supply-service drivers (+ matching cache)
- [ ] F-DRV-10 Route history per driver (origin/destination zone counts), used for route familiarity — old: RouteHistory — new owner: matching-service (driver_scores)
- [ ] F-DRV-11 Driver app: signup, OTP, verification docs upload, vehicle info, online toggle + GPS broadcast, job offers list/accept/reject, jobs, tracking with status steps, pickup/delivery photo proof, delivery pending confirmation, earnings, wallet, transactions, withdrawals, history, disputes, notifications, language settings — new owner: apps/driver-app

## 5. Vehicles
- [ ] F-VEH-1 Create vehicle (plate, VIN, type, category, brand, model, year, capacityKg/M3, image, ownership + insurance docs) — old: POST /vehicles (vehicle.service:createVehicle) — new owner: supply-service POST /drivers/me/vehicles
- [ ] F-VEH-2 List my vehicles — old: GET /vehicles/my — new owner: supply-service GET /drivers/me/vehicles
- [ ] F-VEH-3 Get vehicle by ID — old: GET /vehicles/:vehicleId — new owner: supply-service
- [ ] F-VEH-4 Update vehicle / update status / delete vehicle (service functions only, no route) — old: vehicle.service:updateVehicle/updateVehicleStatus/deleteVehicle — new owner: supply-service PATCH /drivers/me/vehicles/:id
- [ ] F-VEH-5 Vehicle types PICKUP|MINI_TRUCK|MEDIUM_TRUCK|HEAVY_TRUCK; status active|inactive|maintenance|retired — old: enums — new owner: supply-service
- [ ] F-VEH-6 Vehicle compatibility check (type/category vs request) — old: engine/vehicle-compatibility.ts — new owner: supply-service eligible / matching

## 6. KYC / Documents
- [ ] F-KYC-1 User documents (national_id, driver_license, …; front/back; pending|approved|rejected|expired; rejectionReason) — old: UserDocument — new owner: supply-service kyc_documents / driver_documents
- [ ] F-KYC-2 Vehicle documents (insurance, ownership, registration, inspection; issuedAt/expiresAt) — old: VehicleDocument — new owner: supply-service
- [ ] F-KYC-3 Admin list user documents (status, type filters) — old: GET /admin/documents/users — new owner: supply-service GET /admin/kyc/cases
- [ ] F-KYC-4 Admin review user document (approve/reject + reason → eligibility sync, audit) — old: PATCH /admin/documents/users/:id — new owner: supply-service POST /admin/kyc/cases/:id/approve|reject
- [ ] F-KYC-5 Admin list vehicle documents — old: GET /admin/documents/vehicles — new owner: supply-service GET /admin/kyc/cases
- [ ] F-KYC-6 Admin review vehicle document (status, expiresAt, reason) — old: PATCH /admin/documents/vehicles/:id — new owner: supply-service approve/reject
- [ ] F-KYC-7 Insurance expiry check (expire docs, drop eligibility) — old: job matching.insurance-expiry-check, POST /internal/maintenance/insurance-expiry — new owner: supply-service BullMQ job

## 7. Fleet / Organizations
- [ ] F-FLT-1 Organization, OrganizationMember (memberRole), org drivers and vehicles — old: models — new owner: fleet-service organizations, org_members, org_drivers, org_trucks
- [ ] F-FLT-2 Fleet owner claims a pending shipment for the org — old: POST /matching/:shipmentId/claim (fleet_owner) — new owner: fleet-service POST /fleet/orgs/me/assignments (GAP: claim semantics)
- [ ] F-FLT-3 Fleet owner assigns a claimed shipment to an org driver — old: POST /matching/:shipmentId/assign — new owner: fleet-service POST /fleet/orgs/me/assignments → order POST /internal/orders/:id/assign
- [ ] F-FLT-4 Ops metrics (admin, fleet_owner) — old: GET /matching/ops/metrics — new owner: matching-service / fleet analytics
- [ ] F-FLT-5 Admin list organizations / org detail — old: GET /admin/organizations, GET /admin/organizations/:id — new owner: fleet-service GET /admin/orgs
- [ ] F-FLT-6 Admin list companies — old: GET /admin/companies — new owner: customer-service GET /admin/customers?type=company (GAP)
- [ ] F-FLT-7 Fleet web portal (overview, drivers, trucks, shipments, analytics dashboards) — old: web_fleet, MOCK DATA ONLY, no API calls — new owner: apps/fleet-web wired to fleet-service

## 8. Shipments / Orders
- [ ] F-ORD-1 Create shipment with locations, cargo, items, photos, truck type, urgency, schedule (instant or scheduled with min hours and pickup window), engine pricing or legacy price, requestNo — old: POST /shipments (shipment.service:createShipment) — new owner: order-service POST /orders
- [ ] F-ORD-2 Legacy price estimate (weight/volume, fragile, liftgate; VAT 15%, service fee 5%) — old: POST /shipments/estimate-price — new owner: order-service POST /quotes
- [ ] F-ORD-3 Active shipment count — old: GET /shipments/active-count — new owner: order-service GET /orders?status=active (GAP: count path)
- [ ] F-ORD-4 List my shipments (status filter, incl. `active`) — old: GET /shipments/my — new owner: order-service GET /orders
- [ ] F-ORD-5 Get shipment detail — old: GET /shipments/:shipmentId — new owner: order-service GET /orders/:id
- [ ] F-ORD-6 Track shipment — old: GET /shipments/:shipmentId/track — new owner: order-service / trip-service
- [ ] F-ORD-7 Customer confirms receipt (idempotent, triggers payout fallback, final contract PDF, socket + notification) — old: PUT /shipments/:shipmentId/customer-confirm — new owner: order-service POST /orders/:id/confirm-delivery
- [ ] F-ORD-8 Submit shipment rating (overall, punctuality, cargo safety, feedback) — old: POST /shipments/:shipmentId/ratings — new owner: trip-service POST /reviews
- [ ] F-ORD-9 Contract PDF URL — old: GET /shipments/:shipmentId/contract — new owner: order-service GET /orders/:id/contract (GAP)
- [ ] F-ORD-10 Presigned signed-contract URL — old: GET /shipments/:shipmentId/contract/signed — new owner: order-service (storage-kit)
- [ ] F-ORD-11 Cancel shipment (refund first, withdraw offers) — old: POST /matching/:shipmentId/cancel (matchingService.cancel) — new owner: order-service POST /orders/:id/cancel
- [ ] F-ORD-12 Admin list/search freight requests — old: GET /admin/requests — new owner: order-service GET /admin/orders
- [ ] F-ORD-13 Admin request detail (trip, candidate offers, match runs) — old: GET /admin/requests/:id — new owner: order-service GET /admin/orders/:id (+ matching runs)
- [ ] F-ORD-14 Admin cancel request with reason — old: POST /admin/requests/:id/cancel — new owner: order-service POST /orders/:id/cancel (admin)
- [ ] F-ORD-15 Admin customer requests list — old: GET /admin/customers/:id/requests — new owner: order-service GET /admin/orders?customerId=
- [ ] F-ORD-16 Statuses pending|scheduled|matching|matching_failed|driver_assigned|in_transit|delivered|cancelled; scheduleType instant|scheduled; price locked on accept — old: FreightRequestStatus — new owner: order-service state machine (map to the design statuses)
- [ ] F-ORD-17 Shipment photos (cargo) — old: ShipmentPhoto — new owner: order-service order_photos
- [ ] F-ORD-18 Freight request items (material, unit, quantity, appliedRate, lineTotal, rateSource) — old: FreightRequestItem — new owner: order-service order_items

## 9. Pricing (public + admin)
- [ ] F-PRC-1 Public pricing catalog (vehicles, materials, units; Redis snapshot cache) — old: GET /pricing/catalog — new owner: order-service GET /pricing/catalog
- [ ] F-PRC-2 Quote (items, distance, services, road condition, seasonal, discount, capacity check, min fare, VAT, platform fee, comparable range) — old: POST /pricing/quote — new owner: order-service POST /quotes
- [ ] F-PRC-3 Admin full pricing catalog — old: GET /admin/pricing/catalog — new owner: order-service
- [ ] F-PRC-4 Admin vehicle categories list/upsert/delete — old: GET|POST /admin/pricing/vehicles, DELETE /admin/pricing/vehicles/:id — new owner: order-service /admin/pricing/vehicles
- [ ] F-PRC-5 Admin units list/upsert/delete — old: GET|POST /admin/pricing/units, DELETE /admin/pricing/units/:id — new owner: order-service /admin/pricing/units (GAP: not in design table)
- [ ] F-PRC-6 Admin material categories (tree, units with kg/m3 per unit) list/upsert/delete — old: GET|POST /admin/pricing/materials, DELETE /admin/pricing/materials/:id — new owner: order-service /admin/pricing/materials
- [ ] F-PRC-7 Admin item rates (with tiers) list/upsert/delete — old: GET|POST /admin/pricing/rates, DELETE /admin/pricing/rates/:id — new owner: order-service /admin/pricing/rates
- [ ] F-PRC-8 Admin trip rules get/upsert/batch — old: GET|POST|PATCH /admin/pricing/trip-rules — new owner: order-service (tax_rules, platform_fee_rules, surcharges)
- [ ] F-PRC-9 Admin preview quote — old: POST /admin/pricing/preview — new owner: order-service POST /quotes (admin)
- [ ] F-PRC-10 Pricing versions list/create/publish (validate before publish) — old: GET|POST /admin/pricing/versions, POST /admin/pricing/versions/:id/publish — new owner: order-service GET /admin/pricing/versions, POST /admin/pricing/rates/publish
- [ ] F-PRC-11 Pricing audit log — old: GET /admin/pricing/audit (CatalogAudit) — new owner: order-service price_audit
- [ ] F-PRC-12 Market performance (optimal/fair/needs_calibration) — old: GET /admin/pricing/market-performance — new owner: order-service (GAP)
- [ ] F-PRC-13 Rate resolver precedence SUBCATEGORY_VEHICLE > SUBCATEGORY_ALL > CATEGORY_VEHICLE > CATEGORY_ALL > MANUAL_REVIEW; capacity and minimum-volume enforcement BLOCK|WARN|OFF — old: rate-resolver.service, capacity.service — new owner: order-service pricing module
- [ ] F-PRC-14 Catalog seed (vehicle categories, units, materials, rates, rules) — old: prisma/seed.ts:seedPricing, `npm run seed:pricing` — new owner: order-service seed

## 10. Matching / Offers
- [ ] F-MAT-1 Start matching (status check, escrow/paid check, shipment lock, MatchingRun, enqueue attempt) — old: POST /matching/:shipmentId/start — new owner: matching-service (consumes order.matching_requested)
- [ ] F-MAT-2 Matching status — old: GET /matching/:shipmentId/status — new owner: matching-service GET /internal/matching/runs/:orderId (+ order status)
- [ ] F-MAT-3 Candidates list — old: GET /matching/:shipmentId/candidates — new owner: matching-service
- [ ] F-MAT-4 Customer selects a specific driver (sends an offer) — old: POST /matching/:shipmentId/select-driver — new owner: matching-service /offers/... (GAP: not in design)
- [ ] F-MAT-5 Eligible drivers for the customer to pick from (name, rating, trips, vehicle, distance, ETA) — old: GET /matching/:shipmentId/eligible-drivers — new owner: matching-service (GAP)
- [ ] F-MAT-6 Driver offer list (status filter pending/accepted/rejected, paged) — old: GET /matching/offers — new owner: matching-service GET /offers/me
- [ ] F-MAT-7 Offer detail (driver or customer polling) — old: GET /matching/offers/:offerId — new owner: matching-service GET /offers/:id
- [ ] F-MAT-8 Accept offer (transaction, idempotent, withdraw others, lock price, create trip, counters, notifications) — old: POST /matching/offers/:offerId/accept — new owner: matching-service POST /offers/:id/accept → event → order/trip
- [ ] F-MAT-9 Reject offer — old: POST /matching/offers/:offerId/reject — new owner: matching-service POST /offers/:id/reject
- [ ] F-MAT-10 Matching engine: radii 10/20/30/40/50 km, hard filter, rule engine, scoring (distance, travel time, rating, acceptance, completion, route familiarity, vehicle age, reliability), top-N, Redis locks, notified/rejected sets, cooldown, fairness — old: engine/*, services/fairness — new owner: matching-service
- [ ] F-MAT-11 Driver geo (latest location, presence TTL, GEO index, stale presence sweep), travel time via OSRM with haversine fallback — old: services/geo — new owner: supply-service presence + matching
- [ ] F-MAT-12 Surge detection — old: surge.service, job matching.surge.detect — new owner: matching-service surge_rules
- [ ] F-MAT-13 Return-trip suggestion — old: returnTrip.service — new owner: matching-service (GAP)
- [ ] F-MAT-14 Monitoring metrics (timers, outcomes, flag for review) — old: services/monitoring — new owner: matching-service
- [ ] F-MAT-15 Handle trip completed (stats, offers fulfilled, route history) — old: matchingService.handleTripCompleted, POST /internal/events/trip-completed — new owner: matching-service (consumes trip.delivered)
- [ ] F-MAT-16 Driver cancels after accept (penalty, re-match) — old: handleDriverCancelAfterAccept, POST /internal/events/driver-cancelled — new owner: matching/order (trip.cancelled → order SEARCHING)
- [ ] F-MAT-17 Score event intake — old: POST /internal/events/score — new owner: matching-service consumer
- [ ] F-MAT-18 Expire offer (internal) — old: POST /internal/offers/expire — new owner: matching-service job
- [ ] F-MAT-19 Internal matching health/metrics/start — old: GET /internal/matching/health, GET /internal/matching/metrics, POST /internal/matching/start (x-internal-secret) — new owner: matching-service /health/*, /internal/*
- [ ] F-MAT-20 Admin match logs — old: GET /admin/match-logs (MatchLog) — new owner: matching-service GET /internal/matching/runs/:orderId, admin list
- [ ] F-MAT-21 Offer statuses candidate|sent|viewed|accepted|fulfilled|rejected|expired|withdrawn; run statuses queued|running|cancelled|failed|assigned — old: enums — new owner: matching-service (design: PENDING/ACCEPTED/REJECTED/EXPIRED/CANCELLED)
- [ ] F-MAT-22 Scheduled shipments: emergency fallback match at T-30min, T-24h reminder, overdue check, recover delayed jobs on boot — old: server.ts:recoverScheduledJobs, worker processScheduled* — new owner: matching-service + order-service (GAP: scheduling not in design)

## 11. Trips / Tracking / Proof
- [ ] F-TRP-1 Driver trip list (status filter: active, scheduled, delivered,cancelled; paged) — old: GET /trips/my — new owner: trip-service GET /trips/me (GAP: not in design)
- [ ] F-TRP-2 Trip detail — old: GET /trips/:tripId — new owner: trip-service GET /trips/:id
- [ ] F-TRP-3 Driver latest location — old: GET /trips/:tripId/location — new owner: trip-service GET /trips/:id/location (GAP)
- [ ] F-TRP-4 Trip route polyline (OSRM or haversine fallback, traversed polyline) — old: GET /trips/:tripId/route — new owner: trip-service GET /trips/:id/route
- [ ] F-TRP-5 Trip status transitions (assigned→cargo_picked→in_transit→arrived_at_dropoff→delivered, cancelled with refund-first, photos required for pickup/delivery, payout on delivered) — old: PATCH /trips/:tripId/status — new owner: trip-service arrive-pickup/pickup/arrive-dropoff/deliver/cancel
- [ ] F-TRP-6 Trip photos list — old: GET /trips/:tripId/photos — new owner: trip-service (trip_proofs)
- [ ] F-TRP-7 Activate scheduled trip (scheduled → assigned) — old: PATCH /trips/:tripId/activate — new owner: trip-service (GAP)
- [ ] F-TRP-8 Pickup confirm with photos — old: POST /trips/:tripId/pickup-confirm — new owner: trip-service POST /trips/:id/pickup
- [ ] F-TRP-9 Delivery confirm with photos — old: POST /trips/:tripId/delivery-confirm — new owner: trip-service POST /trips/:id/deliver
- [ ] F-TRP-10 Photo upload URL (S3/Supabase presign) — old: POST /trips/photos/upload-url — new owner: trip-service via storage-kit
- [ ] F-TRP-11 Report dispute on trip (2-day window, 410 after close, 409 on duplicate) — old: POST /trips/:tripId/dispute — new owner: admin-service POST /disputes
- [ ] F-TRP-12 Admin trips list (status list, driverId) / detail — old: GET /admin/trips, GET /admin/trips/:id — new owner: trip-service GET /admin/trips
- [ ] F-TRP-13 Trip statuses scheduled|assigned|driver_arriving|cargo_picked|in_transit|arrived_at_dropoff|delivered|cancelled; TripPhoto pickup|delivery — old: enums — new owner: trip-service (map to the design lifecycle)

## 12. Reviews / Ratings
- [ ] F-REV-1 Create review (completed trip, one per reviewer, 1–5) — old: POST /reviews — new owner: trip-service POST /reviews
- [ ] F-REV-2 User review summary — old: GET /reviews/user/:userId/summary — new owner: trip-service GET /reviews/driver/:id
- [ ] F-REV-3 User reviews list — old: GET /reviews/user/:userId — new owner: trip-service
- [ ] F-REV-4 Trip reviews — old: GET /reviews/trip/:tripId — new owner: trip-service
- [ ] F-REV-5 Driver rating avg/count update after review — old: review.service, shipment.service:submitRating — new owner: trip-service rating.updated → supply/matching

## 13. Payments / Chapa
- [ ] F-PAY-1 Init Chapa payment (amount must equal totalPrice, reuse pending, txRef, HTTPS callback check in prod) — old: POST /payments/init — new owner: payment-service POST /payments/checkout
- [ ] F-PAY-2 Pending payment count — old: GET /payments/pending-count — new owner: payment-service (GAP)
- [ ] F-PAY-3 Verify payment by tx_ref with Chapa — old: GET /payments/verify?tx_ref= — new owner: payment-service POST /payments/:id/verify
- [ ] F-PAY-4 Payment by freight request — old: GET /payments/freight-request/:freightRequestId — new owner: payment-service GET /internal/payments/by-order/:orderId (+ owner route)
- [ ] F-PAY-5 Chapa redirect callback (public) — old: GET /payments/callback — new owner: payment-service (GAP: keep the public redirect)
- [ ] F-PAY-6 Chapa webhook (raw body, HMAC signature, atomic pending→paid/failed, auto-refund if order cancelled) — old: POST /payments/webhook — new owner: payment-service POST /payments/webhooks/chapa
- [ ] F-PAY-7 Refund via Chapa (paid→refunding, partial_refund) — old: payment.service:refundPayment, chapa.service:refundPayment — new owner: payment-service POST /payments/:id/refund
- [ ] F-PAY-8 Refund reconciliation job — old: payment.service:reconcileRefunds, job matching.refund-reconciliation — new owner: payment-service reconciliation_runs
- [ ] F-PAY-9 Admin payments list — old: GET /admin/payments — new owner: payment-service GET /admin/payments
- [ ] F-PAY-10 Admin sync payment with Chapa — old: POST /admin/payments/:id/sync — new owner: payment-service (GAP)
- [ ] F-PAY-11 Escrow hold check before matching — old: escrow.service:verifyHold/releaseHold — new owner: order saga (payment.succeeded → SEARCHING)
- [ ] F-PAY-12 Payment statuses pending|paid|refunding|failed|refunded|partial_refund; methods cash|mobile_money|bank_transfer|wallet|card — old: enums — new owner: payment-service

## 14. Wallet / Earnings / Withdrawals
- [ ] F-WAL-1 Credit driver on delivery (freight subtotal, idempotent per trip, payee correction) — old: payment.service:processDeliveryPayment — new owner: payment-service consumes trip.delivered (ledger)
- [ ] F-WAL-2 Earnings summary (today/week/month, trip counts, offers) — old: GET /drivers/me/earnings/summary — new owner: payment-service GET /wallet/me (+ GAP summary)
- [ ] F-WAL-3 Wallet balance (available, pending withdrawals) — old: GET /drivers/me/wallet — new owner: payment-service GET /wallet/me
- [ ] F-WAL-4 Wallet transactions (paged, type filter) — old: GET /drivers/me/transactions — new owner: payment-service GET /wallet/me/transactions
- [ ] F-WAL-5 Withdrawal history — old: GET /drivers/me/withdrawals — new owner: payment-service GET /wallet/me/withdrawals
- [ ] F-WAL-6 Request withdrawal (bank_transfer|mobile_money with details) — old: POST /drivers/me/withdraw — new owner: payment-service POST /wallet/me/withdrawals
- [ ] F-WAL-7 Admin wallets list — old: GET /admin/wallets — new owner: payment-service GET /admin/wallets
- [ ] F-WAL-8 Admin wallet adjust (credit/debit, category, audit) — old: POST /admin/wallets/:userId/adjust — new owner: payment-service POST /admin/ledger/adjustment
- [ ] F-WAL-9 Admin transactions list — old: GET /admin/transactions — new owner: payment-service (GAP path)
- [ ] F-WAL-10 Admin withdrawals list — old: GET /admin/withdrawals — new owner: payment-service GET /admin/withdrawals
- [ ] F-WAL-11 Admin review withdrawal (approved|rejected|paid, bankReference/transactionId, reason) — old: PATCH /admin/withdrawals/:id — new owner: payment-service POST /admin/withdrawals/:id/approve|reject
- [ ] F-WAL-12 Transaction types credit|debit; categories trip_earning|withdrawal|bonus|refund — old: enums — new owner: payment-service ledger
- [ ] F-WAL-13 Backfill wallet credits script — old: scripts/backfill-wallet-credits.ts — new owner: payment-service script

## 15. Notifications / FCM
- [ ] F-NOT-1 List notifications (paged, unread count) — old: GET /notifications — new owner: notification-service GET /notifications/me
- [ ] F-NOT-2 Unread count — old: GET /notifications/unread-count — new owner: notification-service (GAP)
- [ ] F-NOT-3 Mark read — old: PATCH /notifications/:notificationId/read — new owner: notification-service POST /notifications/me/:id/read
- [ ] F-NOT-4 Mark all read — old: POST /notifications/mark-all-read — new owner: notification-service (GAP)
- [ ] F-NOT-5 Bulk delete — old: POST /notifications/delete — new owner: notification-service (GAP)
- [ ] F-NOT-6 Delete one — old: DELETE /notifications/:notificationId — new owner: notification-service (GAP)
- [ ] F-NOT-7 Register FCM token — old: POST /notifications/fcm-token — new owner: notification-service POST /notifications/devices
- [ ] F-NOT-8 Unregister FCM token — old: POST /notifications/fcm-token/unregister — new owner: notification-service (GAP)
- [ ] F-NOT-9 createNotification: translated title/body (en/am/om/ti locales), store in-app, FCM push unless disabled, safe data fields — old: notification.service, utils/locales, fcm.service — new owner: notification-service templates
- [ ] F-NOT-10 Admin send notification (role or targetUserId) — old: POST /admin/notifications/send — new owner: notification-service POST /admin/notifications/broadcast
- [ ] F-NOT-11 Matching notifications (job offer push, offer accepted) — old: modules/.../services/notification — new owner: notification-service consumes matching.*

## 16. Disputes
- [ ] F-DSP-1 Open dispute (customer or driver, reason payment|service|damage|other, description, 2-day window) — old: POST /trips/:tripId/dispute — new owner: admin-service POST /disputes
- [ ] F-DSP-2 Admin disputes list (status, complainant) — old: GET /admin/disputes — new owner: admin-service GET /admin/disputes
- [ ] F-DSP-3 Admin update dispute (status, resolutionNotes) — old: PATCH /admin/disputes/:id — new owner: admin-service POST /admin/disputes/:id/resolve
- [ ] F-DSP-4 Statuses open|investigating|resolved|rejected; openedBy/openedByRole attribution — old: Dispute — new owner: admin-service

## 17. Admin back office
- [ ] F-ADM-1 Users list (role, status, search) — old: GET /admin/users — new owner: admin-service GET /admin/users (calls identity)
- [ ] F-ADM-2 User detail (wallet, profiles) — old: GET /admin/users/:id — new owner: admin-service / identity GET /users/:id
- [ ] F-ADM-3 Update user status (suspend/verify, audit) — old: PATCH /admin/users/:id/status — new owner: identity POST /admin/users/:id/suspend
- [ ] F-ADM-4 Customers list — old: GET /admin/customers — new owner: customer-service GET /admin/customers
- [ ] F-ADM-5 Drivers list (approval, online, eligible) — old: GET /admin/drivers — new owner: supply-service GET /admin/drivers
- [ ] F-ADM-6 Driver detail — old: GET /admin/drivers/:id — new owner: supply-service
- [ ] F-ADM-7 Update driver (eligible, penaltyBalance, organizationId) — old: PATCH /admin/drivers/:id — new owner: supply-service (GAP path)
- [ ] F-ADM-8 Driver analytics — old: GET /admin/drivers/:id/analytics — new owner: supply-service + payment (GAP)
- [ ] F-ADM-9 Vehicles list / detail / status update — old: GET /admin/vehicles, GET /admin/vehicles/:id, PATCH /admin/vehicles/:id/status — new owner: supply-service (GAP path)
- [ ] F-ADM-10 Overview analytics (fleet, operations, financials, pending actions) — old: GET /admin/analytics/overview — new owner: admin-service GET /admin/dashboard/summary
- [ ] F-ADM-11 Revenue analytics by range — old: GET /admin/analytics/revenue — new owner: admin-service (GAP)
- [ ] F-ADM-12 Settings get/update (fee %, radius, base fare, per km, cancel penalty, OTP expiry) — old: GET|PATCH /admin/settings (SystemConfig) — new owner: admin-service GET|PUT /admin/settings
- [ ] F-ADM-13 CSV export (users, drivers, requests, trips, transactions) — old: GET /admin/exports/:entity — new owner: admin-service POST /admin/exports + GET /admin/exports/:id
- [ ] F-ADM-14 Audit logs list (action, targetType) — old: GET /admin/audit-logs (AdminAuditLog, logAdminAudit) — new owner: admin-service GET /admin/audit-logs
- [ ] F-ADM-15 Live fleet snapshot — old: GET /admin/fleet/live — new owner: admin-service GET /admin/dispatch/map
- [ ] F-ADM-16 Fleet WebSocket info — old: GET /admin/ws/fleet — new owner: realtime-gateway (GAP)
- [ ] F-ADM-17 Admin web: login, overview (30s poll), users, drivers, verification, shipments + live tracking modal, finance, disputes, pricing, settings (+ broadcast, audit, export) — new owner: apps/admin-web
- [ ] F-ADM-18 Admin seed user — old: prisma/seed.ts:seedAdmin — new owner: identity-service seed

## 18. Uploads / Contracts PDF / Docs / Health
- [ ] F-UPL-1 Image upload proxy to ImgBB (multer 5 MB, magic bytes check, rate limit 20/15min) — old: POST /uploads/image (imgbb.service) — new owner: storage-kit presigned upload in the owner services (GAP: no /uploads in design)
- [ ] F-UPL-2 S3/Supabase storage service (presign put/get) — old: services/storage/s3.service — new owner: packages/storage-kit
- [ ] F-UPL-3 Contract PDF generation via Puppeteer (on create and on customer confirm) — old: pdf.service:generateShipmentContract — new owner: order-service
- [ ] F-UPL-4 Authenticated static contracts (Bearer or ?token=) — old: GET /contracts/* — new owner: order-service presigned URL (GAP)
- [ ] F-UPL-5 Health — old: GET /health, GET /api/v1/health, GET / — new owner: every service /health/live, /health/ready
- [ ] F-UPL-6 Scalar API docs + OpenAPI JSON — old: GET /docs, /reference, /api/docs, /api/reference, /docs/openapi.json — new owner: openapi.yaml per service (+ gateway docs, GAP)
- [ ] F-UPL-7 XSS sanitize, zod validation writeback, error converter, helmet CSP, CORS config, trust proxy setting — old: middlewares/*, config/cors — new owner: api-gateway + packages

## 19. Background jobs (BullMQ queue `matching`)
- [ ] F-JOB-1 matching.attempt — new owner: matching-service
- [ ] F-JOB-2 matching.wait-response — new owner: matching-service
- [ ] F-JOB-3 offers.expire — new owner: matching-service
- [ ] F-JOB-4 offers.candidate.cleanup (withdraw stale candidates) — new owner: matching-service
- [ ] F-JOB-5 matching.insurance-expiry-check — new owner: supply-service
- [ ] F-JOB-6 matching.scheduled (emergency fallback match) — new owner: matching-service
- [ ] F-JOB-7 matching.scheduled.reminder (T-24h) — new owner: matching/notification
- [ ] F-JOB-8 matching.schedule-overdue-check — new owner: order/matching
- [ ] F-JOB-9 matching.surge.detect — new owner: matching-service
- [ ] F-JOB-10 matching.refund-reconciliation — new owner: payment-service
- [ ] F-JOB-11 matching.cancelled.recent.clear — new owner: matching/supply
- [ ] F-JOB-12 Declared but unused: notifications.send, gps.process, analytics.process, matching.attempt.dlq, notifications.dlq — new owner: notification / trip (DLQ in kafka-kit)

## 20. Realtime (Socket.IO, Redis adapter, JWT handshake)
- [ ] F-RT-1 Handshake auth (auth.token or Bearer header); `connected` ack — new owner: realtime-gateway
- [ ] F-RT-2 Client→server `join`/`leave` room with authorization: `driver:<id>`, `trip:<id>`, `shipment:<id>`, `admin:*` (admin:fleet, admin:dispatch) — new owner: realtime-gateway (design: user/order/driver/dispatch/org rooms, `subscribe.order`)
- [ ] F-RT-3 Client→server `gps:update` {lat,lng,tripId,speed,heading,accuracy,ts} → latest location, presence, broadcast `fleet_update` and `driver:location` to the trip room — new owner: trip-service POST /trips/:id/location + supply POST /drivers/me/location; out `trip.location`, `dispatch.driver`
- [ ] F-RT-4 Client→server `driver:status` {online} → `driver_status`, `fleet:driver_status` to admin — new owner: supply online/offline → `dispatch.driver`
- [ ] F-RT-5 Server→client `offer:new`, `offer:expired`, `offer:withdrawn` (driver room) — new owner: `offer.new`, `offer.cancelled`
- [ ] F-RT-6 Server→client `driver:assigned` (trip + shipment rooms) — new owner: `trip.assigned` / `order.status`
- [ ] F-RT-7 Server→client `tripStatusUpdate` {tripId,status} (trip/shipment/driver rooms) — new owner: `trip.status` / `order.status`
- [ ] F-RT-8 Server→client `matching:started`, `matching:failed`, `match:broadcast`, `trip:activated`, `emergency:notify`, `scheduled:reminder` — new owner: `order.status` / `notification.new` (GAP for scheduled)
- [ ] F-RT-9 Admin namespace `/admin-ws`: `fleet_update`, `fleet:driver_location`, `driver_status`, `fleet:driver_status`, `trip:status_change`, `matching:run_event`, `dispatch_event` envelope — new owner: realtime-gateway `dispatch` room (`dispatch.driver`, `trip.status`, `order.created`)
- [ ] F-RT-10 Presence sweep timer (stale drivers go offline) — new owner: supply-service (90 s heartbeat rule)

## 21. Scripts / seed / tests
- [ ] F-SCR-1 seed admin + pricing (`prisma db seed`, `seed:pricing`) — new owner: identity + order seeds
- [ ] F-SCR-2 seed-matching-request, seed-many-drivers, seed-test-driver, simulate-drivers, simulate-dispatch-stream, verify-matching — new owner: matching/supply dev scripts
- [ ] F-SCR-3 repair-stuck-assignment, backfill-wallet-credits — new owner: order / payment ops scripts
- [ ] F-SCR-4 Old tests (jest + supertest): admin.auth, admin.documents, admin.drivers-fleet, admin.finance, admin.fleet-live, admin.operations, admin.pricing, admin.system-analytics, admin.users, company.customer-access, disputes.attribution, disputes.policy, docs, driver.earnings, driver.geo, driver.trips, myTrips.filter, notify.job-offer, offer.accept, presignedUpload, pricing.auto, pricing.capacity, pricing.engine, pricing.legacy-parity, pricing.rate-resolver, shipment.customer-confirm, tripRoute.traversed, tripRoute.validation, trustProxy.config, trustProxy, upload, validationWriteback, vehicle-compatibility — new owner: unit tests ported into the owning services
- [ ] F-SCR-5 run-api-tests.sh, Postman collections (yenechinet, yenechinet-full) — new owner: docs/ (update paths)
- [ ] F-SCR-6 Docker (node:20-alpine, chromium for puppeteer, non-root, migrate on start), docker-compose (postgres, redis) — new owner: infra/docker, per-service Dockerfile

## 22. Data model (old Prisma) → owner
- [ ] F-DATA-1 User, AuthToken → identity
- [ ] F-DATA-2 CustomerProfile, CompanyProfile, Location (addresses), PreferredDriver → customer
- [ ] F-DATA-3 DriverProfile, Vehicle, UserDocument, VehicleDocument, RouteHistory → supply (RouteHistory → matching)
- [ ] F-DATA-4 Organization, OrganizationMember → fleet
- [ ] F-DATA-5 FreightRequest, FreightRequestItem, ShipmentPhoto, ContractPdf, Location (pickup/dropoff snapshot), VehicleCategory, Unit, MaterialCategory, MaterialCategoryUnit, ItemRate, ItemRateTier, TripRule, PricingVersion, CatalogAudit → order
- [ ] F-DATA-6 MatchingRun, DriverOffer, MatchLog → matching
- [ ] F-DATA-7 Trip, TripPhoto, Review → trip
- [ ] F-DATA-8 Payment, WalletAccount, Transaction, WithdrawalRequest → payment (Float → integer santim)
- [ ] F-DATA-9 Notification, FcmToken → notification
- [ ] F-DATA-10 Dispute, AdminAuditLog, SystemConfig → admin
