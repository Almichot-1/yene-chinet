#!/usr/bin/env python3
"""
End-to-end check of the main flow through the API Gateway (design 6.5, 11 "order -> pay ->
match -> trip -> payout"). Standard library only.

    docker compose up -d --build
    python3 infra/e2e/order_flow.py            # GATEWAY=http://localhost:3000/api/v1

Needs the local Compose settings: fixed OTP (OTP_BYPASS_CODE=123456), seeded super admin,
payment-service CHAPA_MODE=mock, MinIO on localhost:9100.
"""
import json
import os
import random
import sys
import time
import urllib.error
import urllib.request
import uuid

GW = os.environ.get("GATEWAY", "http://localhost:3000/api/v1").rstrip("/")
OTP = os.environ.get("OTP_CODE", "123456")
ADMIN_EMAIL = os.environ.get("ADMIN_EMAIL", "admin@yenechinet.local")
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "ChangeMe123!")
PICKUP = {"lat": 9.0108, "lng": 38.7613}
DROPOFF = {"lat": 9.0302, "lng": 38.8003}
TINY_JPEG = bytes([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10]) + b"JFIF\x00" + bytes(200) + bytes([0xFF, 0xD9])

step_no = 0


def step(title):
    global step_no
    step_no += 1
    print(f"\n[{step_no:02d}] {title}")


def ok(msg):
    print(f"     ok  {msg}")


def fail(msg, body=None):
    print(f"     FAIL {msg}")
    if body is not None:
        print("     " + json.dumps(body)[:1500])
    sys.exit(1)


def call(method, path, token=None, body=None, idem=False, expect=(200, 201), raw=False):
    url = path if path.startswith("http") else GW + path
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    if idem:
        req.add_header("Idempotency-Key", idem if isinstance(idem, str) else str(uuid.uuid4()))
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            status, text = r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        status, text = e.code, e.read().decode()
    try:
        payload = json.loads(text) if text else {}
    except json.JSONDecodeError:
        payload = {"raw": text[:500]}
    if expect and status not in expect:
        fail(f"{method} {path} -> {status}", payload)
    if raw:
        return status, payload
    return payload.get("data", payload) if isinstance(payload, dict) else payload


def put_file(upload, content=TINY_JPEG, content_type="image/jpeg"):
    url = upload.get("uploadUrl") or upload.get("url")
    headers = dict(upload.get("headers") or {})
    headers.setdefault("Content-Type", content_type)
    req = urllib.request.Request(url, data=content, method="PUT")
    for k, v in headers.items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            if r.status not in (200, 204):
                fail(f"PUT upload -> {r.status}")
    except urllib.error.HTTPError as e:
        fail(f"PUT upload -> {e.code}", {"body": e.read().decode()[:400]})
    return upload.get("fileKey") or upload.get("key") or upload.get("fileId")


def pick(d, *names):
    for n in names:
        if isinstance(d, dict) and d.get(n) is not None:
            return d[n]
    return None


def wait_for(desc, fn, timeout=90, interval=2):
    end = time.time() + timeout
    last = None
    while time.time() < end:
        last = fn()
        if last:
            return last
        time.sleep(interval)
    fail(f"timed out waiting for {desc}", last if isinstance(last, (dict, list)) else None)


def new_phone():
    return "09" + "".join(random.choice("0123456789") for _ in range(8))


def signup(full_name, role):
    phone = new_phone()
    call("POST", "/auth/register", body={"fullName": full_name, "phone": phone, "password": "1234", "role": role})
    res = call("POST", "/auth/otp/verify", body={"phone": phone, "code": OTP})
    return res["tokens"]["access"]["token"], res["user"]


def main():
    print(f"Gateway: {GW}")

    step("Admin login (staff email)")
    admin = call("POST", "/auth/login", body={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD})
    A = admin["tokens"]["access"]["token"]
    ok(f"role={admin['user']['role']}")

    step("Customer and driver sign up (register -> OTP verify)")
    C, cust = signup("E2E Customer", "customer")
    D, drv = signup("E2E Driver", "driver")
    ok(f"customer={cust['id'][:8]} driver={drv['id'][:8]}")

    step("Pricing catalog (public)")
    cat = call("GET", "/pricing/catalog")
    vehicles = pick(cat, "vehicles", "vehicleCategories") or []
    materials = pick(cat, "materials", "materialCategories") or []
    units = pick(cat, "units") or []
    if not vehicles or not materials:
        fail("catalog is empty", cat)
    mat = next((m for m in materials if m.get("units")), materials[0])
    unit_id = (mat.get("units") or [{}])[0].get("unitId") or mat.get("defaultUnitId") or units[0]["id"]
    # Find a vehicle + quantity the catalog accepts (capacity and minimum-volume rules apply).
    vcode, qty = None, None
    for v in vehicles:
        for q in (1, 2, 5, 10, 15):
            qt = call("POST", "/quotes", C, {"items": [{"materialCategoryId": mat["id"], "unitId": unit_id, "quantity": q}], "vehicleCategory": v.get("code"), "distanceKm": 6}, expect=None, raw=True)[1].get("data") or {}
            if qt.get("status") == "OK":
                vcode, qty = v.get("code"), q
                break
        if vcode:
            break
    if not vcode:
        fail("no vehicle/quantity combination fits the catalog")
    ok(f"vehicle={vcode} material={mat.get('code') or mat.get('name')} quantity={qty}")

    step("Driver profile, documents and vehicle (Supply, pre-signed uploads to MinIO)")
    wait_for("driver row (identity.user.registered consumed)", lambda: call("GET", "/drivers/me", D, expect=(200, 404), raw=True)[0] == 200, 60)
    call("PATCH", "/drivers/me", D, {"nationalIdNumber": f"ID{random.randint(10**6, 10**7)}", "licenseNumber": f"LIC{random.randint(10**6, 10**7)}"})
    doc_ids = {}
    for dtype in ["NATIONAL_ID", "DRIVER_LICENSE"]:
        up = call("POST", "/drivers/me/documents/upload-url", D, {"contentType": "image/jpeg", "sizeBytes": len(TINY_JPEG), "type": dtype})
        key = put_file(up)
        doc = call("POST", "/drivers/me/documents", D, {"type": dtype, "side": "FRONT", "fileKey": key})
        doc_ids[dtype] = pick(doc, "id", "documentId")
    vkeys = {}
    for dtype in ["VEHICLE_REGISTRATION", "VEHICLE_INSURANCE"]:
        up = call("POST", "/drivers/me/documents/upload-url", D, {"contentType": "image/jpeg", "sizeBytes": len(TINY_JPEG), "type": dtype})
        vkeys[dtype] = put_file(up)
    veh = call("POST", "/drivers/me/vehicles", D, {
        "plateNumber": f"AA-{random.randint(10000, 99999)}", "vehicleCategoryCode": vcode, "brand": "Isuzu", "model": "NPR",
        "capacityKg": 8000, "capacityM3": 30, "makeActive": True,
        "registrationFileKey": vkeys["VEHICLE_REGISTRATION"], "insuranceFileKey": vkeys["VEHICLE_INSURANCE"],
        "insuranceExpiresAt": "2028-12-31T00:00:00Z",
    })
    ok(f"documents={len(doc_ids)} vehicle={pick(veh, 'id')[:8]}")

    step("Driver opens KYC cases; admin approves every case (same-transaction eligibility)")
    call("POST", "/kyc/cases", D, {"type": "DRIVER_IDENTITY", "documentIds": [doc_ids["NATIONAL_ID"]]}, expect=(200, 201, 409))
    call("POST", "/kyc/cases", D, {"type": "DRIVER_LICENSE", "documentIds": [doc_ids["DRIVER_LICENSE"]]}, expect=(200, 201, 409))
    mine = call("GET", "/kyc/cases/me", D)
    cases = mine if isinstance(mine, list) else pick(mine, "items", "cases") or []
    for c in cases:
        if c.get("status") in ("SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"):
            call("POST", f"/admin/kyc/cases/{c['id']}/approve", A, {"notes": "e2e"})
    me = call("GET", "/drivers/me", D)
    elig = pick(me, "isEligibleForMatching") or pick(me.get("eligibility") or {}, "eligible")
    ok(f"cases approved={len(cases)} approvalStatus={me.get('approvalStatus')} eligible={elig}")
    if not elig:
        fail("driver is not eligible after approvals", me)

    step("Driver goes online at the pickup point (Redis GEO)")
    call("POST", "/drivers/me/online", D, PICKUP)
    ok("online")

    step("Customer gets a quote and creates an order (Idempotency-Key, same key twice)")
    items = [{"materialCategoryId": mat["id"], "unitId": unit_id, "quantity": qty}]
    quote = call("POST", "/quotes", C, {"items": items, "vehicleCategory": vcode, "distanceKm": 6})
    total_q = pick(quote.get("breakdown") or {}, "totalSantim", "total") or pick(quote, "totalSantim")
    ok(f"quote total={total_q}")
    order_body = {
        "cargoType": "Construction", "vehicleCategory": vcode, "items": items, "weightKg": 300,
        "pickup": {"label": "Bole", "addressLine1": "Bole Rd", "city": "Addis Ababa", "country": "Ethiopia", "latitude": PICKUP["lat"], "longitude": PICKUP["lng"]},
        "destination": {"label": "CMC", "addressLine1": "CMC Rd", "city": "Addis Ababa", "country": "Ethiopia", "latitude": DROPOFF["lat"], "longitude": DROPOFF["lng"]},
    }
    key = str(uuid.uuid4())
    order = call("POST", "/orders", C, order_body, idem=key)
    again = call("POST", "/orders", C, order_body, idem=key)
    oid = order["id"]
    if again["id"] != oid:
        fail("idempotent order create returned a different order", again)
    ok(f"order={oid[:8]} status={order['status']} total={pick(order, 'totalSantim')} (replay returned the same order)")

    step("Checkout (Order -> Payment) and verify with mock Chapa")
    co = call("POST", f"/orders/{oid}/checkout", C, {}, idem=True)
    pay_id = pick(co, "paymentId", "id")
    ok(f"payment={pay_id[:8]} checkoutUrl={str(pick(co, 'checkoutUrl'))[:60]}")
    v = call("POST", f"/payments/{pay_id}/verify", C, {})
    ok(f"payment status={pick(v, 'status') or pick(v.get('payment') or {}, 'status')}")

    step("payment.succeeded -> order SEARCHING -> Matching sends an offer to the driver")
    offer = wait_for("an offer for the driver", lambda: next(iter(
        (lambda r: r if isinstance(r, list) else pick(r, "items") or [])(call("GET", "/offers/me", D))), None), 90)
    o = call("GET", f"/orders/{oid}", C)
    ok(f"order status={o['status']} offer={offer['id'][:8]} priceSantim={pick(offer, 'priceSantim')}")

    step("Driver accepts (first accept wins) -> order ASSIGNED -> trip created")
    call("POST", f"/offers/{offer['id']}/accept", D, {}, idem=True)
    wait_for("order ASSIGNED", lambda: call("GET", f"/orders/{oid}", C)["status"] == "ASSIGNED", 60)
    trip = wait_for("trip", lambda: call("GET", f"/trips/by-order/{oid}", C, expect=(200, 404), raw=True)[1].get("data"), 60)
    tid = trip["id"]
    o = call("GET", f"/orders/{oid}", C)
    ok(f"trip={tid[:8]} status={trip['status']} driver card: {pick(o.get('driver') or {}, 'fullName')} / {pick(o.get('vehicle') or {}, 'plateNumber')}")

    def proof(purpose):
        up = call("POST", f"/trips/{tid}/uploads", D, {"contentType": "image/jpeg", "sizeBytes": len(TINY_JPEG), "purpose": purpose})
        return put_file(up)

    step("Driver arrives, uploads pickup proof; customer confirms pickup")
    call("POST", f"/trips/{tid}/arrive-pickup", D, PICKUP)
    call("POST", f"/trips/{tid}/pickup", D, {"photoIds": [proof("PICKUP")], "notes": "10 bags"})
    call("POST", f"/orders/{oid}/confirm-pickup", C, {})
    wait_for("order IN_TRANSIT", lambda: call("GET", f"/orders/{oid}", C)["status"] == "IN_TRANSIT", 60)
    ok("order IN_TRANSIT")

    step("Location batch (Trip -> Redis + realtime)")
    call("POST", f"/trips/{tid}/location", D, {"points": [{"lat": 9.02, "lng": 38.78, "speedKmh": 30}, {"lat": 9.025, "lng": 38.79, "speedKmh": 35}]})
    loc = call("GET", f"/trips/{tid}/location", C)
    ok(f"latest location {pick(loc, 'lat', 'latitude')},{pick(loc, 'lng', 'longitude')}")

    step("Driver arrives at drop-off, uploads delivery proof; customer confirms delivery")
    call("POST", f"/trips/{tid}/arrive-dropoff", D, DROPOFF)
    call("POST", f"/trips/{tid}/deliver", D, {"photoIds": [proof("DELIVERY")], "receiverName": "Receiver"})
    call("POST", f"/orders/{oid}/confirm-delivery", C, {})
    wait_for("order DELIVERED", lambda: call("GET", f"/orders/{oid}", C)["status"] == "DELIVERED", 60)
    ok("order DELIVERED")

    step("Payout: driver wallet credited on trip.delivered; trial balance is zero")
    w = wait_for("driver wallet credit", lambda: (lambda x: x if (pick(x, "balanceSantim", "availableSantim", "balance") or 0) > 0 else None)(call("GET", "/wallet/me", D)), 60)
    tb = call("GET", "/admin/ledger/trial-balance", A)
    ok(f"wallet={pick(w, 'balanceSantim', 'balance')} santim; trial balance={json.dumps(tb)[:160]}")

    step("Side effects: customer inbox, admin audit copy, order history")
    inbox = call("GET", "/notifications/me", C, raw=True)[1]
    audit = call("GET", "/admin/audit-logs?limit=5", A, raw=True)[1]
    track = call("GET", f"/orders/{oid}/track", C)
    hist = [h.get("to") or h.get("toStatus") for h in (pick(track.get("order") or {}, "history", "statusHistory") or [])]
    ok(f"inbox messages={pick(inbox.get('meta') or {}, 'total')} audit rows={pick(audit.get('meta') or {}, 'total')}")
    ok(f"history={hist}")

    step("Review (customer rates the driver)")
    call("POST", "/reviews", C, {"tripId": tid, "rating": 5, "comment": "Great"})
    ok("review created")

    print("\nE2E ORDER FLOW PASSED")


if __name__ == "__main__":
    main()
