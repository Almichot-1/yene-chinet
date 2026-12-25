import { makeWorld, north, orderSnapshot, request } from './fakes';

const ORDER = '11111111-1111-4111-8111-111111111111';
const CUSTOMER = '22222222-2222-4222-8222-222222222222';

function seedDrivers(w: ReturnType<typeof makeWorld>, specs: [string, number, boolean?][]) {
  for (const [id, km, online = true] of specs) {
    const p = north(km);
    w.geo.add(id, p.lat, p.lng, online);
    w.supply.setDriver(id);
  }
}

describe('MatchingEngine — search and offers (design 5.8)', () => {
  it('grows the radius 5 -> 10 km until it finds drivers', async () => {
    const w = makeWorld();
    seedDrivers(w, [['far', 8]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    expect(w.geo.searches).toEqual([5, 10]);
    expect(w.repo.offers).toHaveLength(1);
    expect(w.repo.offers[0]).toMatchObject({ driverId: 'far', status: 'PENDING', batch: 1, priceSantim: 1_000_000 });
  });

  it('offers the top N (default 5), locks them for 35 s, expires in 30 s, publishes offer_created', async () => {
    const w = makeWorld();
    seedDrivers(w, [['d1', 0.5], ['d2', 1], ['d3', 1.5], ['d4', 2], ['d5', 2.5], ['d6', 3], ['d7', 3.5]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    const offered = w.repo.offers.map((o) => o.driverId).sort();
    expect(offered).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
    expect([...w.supply.locks.keys()].sort()).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
    expect(w.repo.attempts.filter((a) => a.outcome === 'NOT_SELECTED').map((a) => a.driverId).sort()).toEqual(['d6', 'd7']);
    const o = w.repo.offers[0];
    expect(o.expiresAt.getTime() - w.clock.t).toBe(30_000);
    expect(w.repo.events.filter((e) => e.type === 'matching.offer_created')).toHaveLength(5);
    expect(w.realtime.sent.filter((s) => s.event === 'offer.new')).toHaveLength(5);
    expect(w.realtime.sent[0].rooms[0]).toMatch(/^driver:/);
    expect(w.scheduler.timeouts).toHaveLength(1);
  });

  it('scenario 5: a driver who went offline gets no offer', async () => {
    const w = makeWorld();
    seedDrivers(w, [['offline', 1, false], ['online', 2]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    expect(w.repo.offers.map((o) => o.driverId)).toEqual(['online']);
    expect(w.repo.attempts.find((a) => a.driverId === 'offline')?.outcome).toBe('SKIPPED_OFFLINE');
    expect(w.supply.eligibleCalls.flat()).not.toContain('offline');
  });

  it('skips ineligible, rate-limited and already-locked drivers and records why', async () => {
    const w = makeWorld();
    seedDrivers(w, [['kyc', 1], ['busy', 1.2], ['limited', 1.4], ['ok', 2]]);
    w.supply.ineligible.add('kyc');
    w.supply.locks.set('busy', 'other-order');
    w.fairness.limited.add('limited');
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    expect(w.repo.offers.map((o) => o.driverId)).toEqual(['ok']);
    const outcome = (id: string) => w.repo.attempts.find((a) => a.driverId === id)?.outcome;
    expect(outcome('kyc')).toBe('SKIPPED_NOT_ELIGIBLE');
    expect(outcome('busy')).toBe('SKIPPED_NOT_ELIGIBLE');
    expect(outcome('limited')).toBe('SKIPPED_RATE_LIMITED');
  });

  it('is idempotent for a repeated order.matching_requested', async () => {
    const w = makeWorld();
    seedDrivers(w, [['d1', 1]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    const a = await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    const b = await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    expect(a.id).toBe(b.id);
    expect(w.repo.offers).toHaveLength(1);
  });

  it('falls back to event data when the order snapshot is unavailable', async () => {
    const w = makeWorld();
    seedDrivers(w, [['d1', 1]]);
    w.orders.getOrder = async () => { throw new Error('order-service down'); };
    await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    expect(w.repo.offers).toHaveLength(1);
    expect(w.repo.offers[0].priceSantim).toBe(1_200_000);
  });

  it('offers the preferred driver alone in the first batch', async () => {
    const w = makeWorld();
    seedDrivers(w, [['near', 0.5], ['fav', 4]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    await w.engine.startFromRequest(request(ORDER, CUSTOMER, { preferredDriverId: 'fav' }) as any);
    expect(w.repo.offers.map((o) => o.driverId)).toEqual(['fav']);
  });
});

describe('MatchingEngine — accept / reject / expire', () => {
  async function twoOffers() {
    const w = makeWorld();
    seedDrivers(w, [['a', 1], ['b', 2]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    const oa = w.repo.offers.find((o) => o.driverId === 'a')!;
    const ob = w.repo.offers.find((o) => o.driverId === 'b')!;
    return { w, oa, ob };
  }

  it('scenario 4: two drivers accept at the same time — exactly one wins', async () => {
    const { w, oa, ob } = await twoOffers();
    const results = await Promise.allSettled([w.engine.accept(oa.id, 'a'), w.engine.accept(ob.id, 'b')]);
    const wins = results.filter((r) => r.status === 'fulfilled');
    const losses = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(wins).toHaveLength(1);
    expect(losses).toHaveLength(1);
    expect(losses[0].reason).toMatchObject({ status: 409, code: 'OFFER_ALREADY_TAKEN' });
    expect(w.repo.offers.filter((o) => o.status === 'ACCEPTED')).toHaveLength(1);
    expect(w.repo.events.filter((e) => e.type === 'matching.offer_accepted')).toHaveLength(1);
    expect(w.repo.runs[0].status).toBe('ASSIGNED');
  });

  it('the repository alone enforces one ACCEPTED offer per order (unique index)', async () => {
    const { w, oa, ob } = await twoOffers();
    const now = new Date(w.clock.t);
    const [r1, r2] = await Promise.all([w.repo.acceptOffer(oa.id, 'a', now), w.repo.acceptOffer(ob.id, 'b', now)]);
    expect([r1.kind, r2.kind].sort()).toEqual(['ACCEPTED', 'TAKEN']);
  });

  it('accept cancels the other offers, releases locks and notifies the losers', async () => {
    const { w, oa, ob } = await twoOffers();
    const res = await w.engine.accept(oa.id, 'a');
    expect(res.offer.status).toBe('ACCEPTED');
    expect(w.repo.offers.find((o) => o.id === ob.id)!.status).toBe('CANCELLED');
    expect(w.supply.locks.size).toBe(0);
    expect(w.realtime.sent.find((s) => s.event === 'offer.cancelled')).toMatchObject({ rooms: ['driver:b'], payload: { reason: 'TAKEN' } });
    expect(w.fairness.accepted).toEqual(['a']);
    // exact coordinates are revealed after acceptance only
    expect(res.offer.order.pickup?.lat).toBe(9.0108);
  });

  it('accept is idempotent for the same driver', async () => {
    const { w, oa } = await twoOffers();
    await w.engine.accept(oa.id, 'a');
    const again = await w.engine.accept(oa.id, 'a');
    expect(again.replayed).toBe(true);
    expect(w.repo.events.filter((e) => e.type === 'matching.offer_accepted')).toHaveLength(1);
  });

  it('rejects accept of an expired offer and of someone else\'s offer', async () => {
    const { w, oa, ob } = await twoOffers();
    await expect(w.engine.accept(ob.id, 'a')).rejects.toMatchObject({ status: 403 });
    w.advance(31_000);
    await expect(w.engine.accept(oa.id, 'a')).rejects.toMatchObject({ status: 409, code: 'OFFER_EXPIRED' });
  });

  it('hides exact coordinates before acceptance', async () => {
    const { w, oa } = await twoOffers();
    const view = (await import('../../src/modules/matching/offer-view')).toOfferView(oa, w.repo.runs[0]);
    expect(view.order.pickup?.lat).toBe(9.01);
  });

  it('exhausts after 3 batches when every offer is rejected (publishes matching.offer_exhausted)', async () => {
    const w = makeWorld();
    seedDrivers(w, [['only', 1]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    const run = await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    const offer = w.repo.offers[0];
    await w.engine.reject(offer.id, 'only', 'too far');
    expect(w.scheduler.nexts).toEqual([{ runId: run.id, delayMs: 0 }]);
    await w.engine.runBatch(run.id); // batch 2: nobody new
    expect(w.repo.runs[0].batch).toBe(2);
    await w.engine.runBatch(run.id); // batch 3: nobody new -> exhausted
    expect(w.repo.runs[0].status).toBe('EXHAUSTED');
    const ev = w.repo.events.filter((e) => e.type === 'matching.offer_exhausted');
    expect(ev).toHaveLength(1);
    expect(ev[0].payload).toEqual({ orderId: ORDER, attempts: 3 });
    await w.engine.runBatch(run.id);
    expect(w.repo.events.filter((e) => e.type === 'matching.offer_exhausted')).toHaveLength(1);
  });

  it('expired offers move the run to the next batch with new drivers', async () => {
    const w = makeWorld({ topN: 1 });
    seedDrivers(w, [['first', 1], ['second', 2]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    const run = await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    expect(w.repo.offers.map((o) => o.driverId)).toEqual(['first']);
    w.advance(30_000);
    await w.engine.expireDue(run.id);
    expect(w.repo.offers.find((o) => o.driverId === 'first')!.status).toBe('EXPIRED');
    expect(w.repo.offers.find((o) => o.driverId === 'second')).toMatchObject({ status: 'PENDING', batch: 2 });
    expect(w.supply.locks.has('first')).toBe(false);
  });

  it('a batch is not re-run while offers are still pending (CAS claim)', async () => {
    const w = makeWorld();
    seedDrivers(w, [['a', 1], ['b', 2]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    const run = await w.engine.startFromRequest(request(ORDER, CUSTOMER) as any);
    await Promise.all([w.engine.runBatch(run.id), w.engine.runBatch(run.id)]);
    expect(w.repo.runs[0].batch).toBe(1);
    expect(w.repo.offers).toHaveLength(2);
  });

  it('order.cancelled cancels open offers and releases locks', async () => {
    const { w } = await twoOffers();
    const n = await w.engine.cancelOrder(ORDER);
    expect(n).toBe(2);
    expect(w.repo.offers.every((o) => o.status === 'CANCELLED')).toBe(true);
    expect(w.supply.locks.size).toBe(0);
    expect(w.repo.runs[0].status).toBe('CANCELLED');
  });

  it('sweeper expires overdue offers of lost timers', async () => {
    const { w } = await twoOffers();
    w.advance(60_000);
    expect(await w.engine.sweepOverdue()).toBe(1);
    expect(w.repo.offers.filter((o) => o.status === 'EXPIRED')).toHaveLength(2);
  });
});

describe('MatchingEngine — customer-chosen driver (old feature)', () => {
  it('lists eligible drivers nearest first and sends an offer to the chosen one', async () => {
    const w = makeWorld();
    seedDrivers(w, [['x', 3], ['y', 1]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    const list = await w.engine.eligibleDriversForOrder(ORDER, { id: CUSTOMER, role: 'CUSTOMER' });
    expect(list.map((d) => d.driverUserId)).toEqual(['y', 'x']);
    const r = await w.engine.selectDriver(ORDER, { id: CUSTOMER, role: 'CUSTOMER' }, 'x');
    expect(w.repo.offers).toHaveLength(1);
    expect(r.offer.driverId).toBe('x');
    expect(w.repo.runs[0].source).toBe('CUSTOMER_SELECTED');
    // a rejection does not start automatic batches for a customer-chosen run
    await w.engine.reject(r.offerId, 'x', null);
    await w.engine.runBatch(w.repo.runs[0].id);
    expect(w.repo.offers).toHaveLength(1);
    const status = await w.engine.status(ORDER, { id: CUSTOMER, role: 'CUSTOMER' });
    expect(status.offers[0]).toMatchObject({ driverId: 'x', status: 'REJECTED' });
  });

  it('refuses other customers and orders that are not SEARCHING', async () => {
    const w = makeWorld();
    seedDrivers(w, [['x', 1]]);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER, { status: 'AWAITING_PAYMENT' }));
    await expect(w.engine.selectDriver(ORDER, { id: 'someone-else', role: 'CUSTOMER' }, 'x')).rejects.toMatchObject({ status: 403 });
    await expect(w.engine.selectDriver(ORDER, { id: CUSTOMER, role: 'CUSTOMER' }, 'x')).rejects.toMatchObject({ status: 422, code: 'INVALID_ORDER_STATE' });
  });

  it('refuses a driver who is not eligible', async () => {
    const w = makeWorld();
    seedDrivers(w, [['x', 1]]);
    w.supply.ineligible.add('x');
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    await expect(w.engine.selectDriver(ORDER, { id: CUSTOMER, role: 'CUSTOMER' }, 'x')).rejects.toMatchObject({ code: 'DRIVER_NOT_ELIGIBLE' });
  });
});

describe('MatchingEngine — stats events', () => {
  it('updates ratings from review.created and rating.updated', async () => {
    const w = makeWorld();
    await w.engine.onReviewCreated({ reviewId: 'r', tripId: 't', driverId: 'd', rating: 4 });
    await w.engine.onReviewCreated({ reviewId: 'r2', tripId: 't', driverId: 'd', rating: 2 });
    expect(w.repo.scores.get('d')).toMatchObject({ ratingAvg: 3, ratingCount: 2 });
    await w.engine.onReviewCreated({ reviewId: 'r3', tripId: 't', driverId: 'd', rating: 1, reviewedUserId: 'customer' });
    expect(w.repo.scores.get('d')!.ratingCount).toBe(2);
    await w.engine.onRatingUpdated({ driverId: 'd', rating: 4.6, ratingCount: 31 });
    expect(w.repo.scores.get('d')).toMatchObject({ ratingAvg: 4.6, ratingCount: 31 });
  });

  it('trip.delivered counts the trip and suggests return trips from the drop-off city', async () => {
    const w = makeWorld();
    seedDrivers(w, [['d1', 1]]);
    const other = '33333333-3333-4333-8333-333333333333';
    w.orders.orders.set(other, orderSnapshot(other, CUSTOMER));
    await w.engine.startFromRequest(request(other, CUSTOMER) as any);
    w.orders.orders.set(ORDER, orderSnapshot(ORDER, CUSTOMER));
    await w.engine.onTripDelivered({ tripId: 't', orderId: ORDER, driverId: 'drv', proofIds: [] });
    expect(w.repo.scores.get('drv')!.completedTrips).toBe(1);
    expect(w.notify.sent[0]).toMatchObject({ userId: 'drv', templateKey: 'return_trip_suggestion' });
  });

  it('a driver cancellation marks the driver as cancelled recently', async () => {
    const w = makeWorld();
    await w.engine.onTripCancelled({ tripId: 't', driverId: 'd', cancelledBy: 'DRIVER' });
    expect(w.repo.scores.get('d')).toMatchObject({ cancelledTrips: 1, cancelledRecently: true });
  });
});
