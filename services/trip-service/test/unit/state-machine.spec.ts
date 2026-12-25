import { assertTransition, canDriverCancel, canTransition, confirmationState, parseStatusFilter, TRIP_TRANSITIONS } from '../../src/modules/trip/trip-state.machine';

describe('trip state machine (design 5.9)', () => {
  it('follows the happy path', () => {
    const path = ['ASSIGNED', 'DRIVER_EN_ROUTE', 'ARRIVED_PICKUP', 'PICKED_UP', 'IN_TRANSIT', 'ARRIVED_DROPOFF', 'DELIVERED'];
    for (let i = 1; i < path.length; i += 1) expect(canTransition(path[i - 1], path[i])).toBe(true);
  });
  it('rejects skipping steps and leaving terminal states', () => {
    expect(canTransition('ASSIGNED', 'PICKED_UP')).toBe(false);
    expect(canTransition('PICKED_UP', 'DELIVERED')).toBe(false);
    for (const t of ['DELIVERED', 'CANCELLED', 'FAILED']) expect(TRIP_TRANSITIONS[t as 'DELIVERED']).toEqual([]);
    expect(() => assertTransition('DELIVERED', 'IN_TRANSIT')).toThrow(expect.objectContaining({ status: 422, code: 'INVALID_TRIP_STATE' }));
  });
  it('allows CANCELLED only before pickup', () => {
    expect(canTransition('ARRIVED_PICKUP', 'CANCELLED')).toBe(true);
    expect(canTransition('PICKED_UP', 'CANCELLED')).toBe(false);
    expect(canTransition('IN_TRANSIT', 'FAILED')).toBe(true);
    expect(canDriverCancel('DRIVER_EN_ROUTE')).toBe(true);
    expect(canDriverCancel('IN_TRANSIT')).toBe(false);
  });
  it('maps old status filters', () => {
    expect(parseStatusFilter('delivered,cancelled').sort()).toEqual(['CANCELLED', 'DELIVERED']);
    expect(parseStatusFilter('active')).toContain('PICKED_UP');
    expect(parseStatusFilter('cargo_picked')).toEqual(['PICKED_UP']);
    expect(parseStatusFilter('IN_TRANSIT')).toEqual(['IN_TRANSIT']);
    expect(parseStatusFilter(undefined)).toEqual([]);
  });
});

describe('handover confirmation rules', () => {
  it('pickup needs the driver proof first', () => {
    expect(confirmationState({ status: 'ARRIVED_PICKUP' }, 'PICKUP')).toBe('PROOF_MISSING');
    expect(confirmationState({ status: 'PICKED_UP' }, 'PICKUP')).toBe('ACCEPT');
    expect(confirmationState({ status: 'IN_TRANSIT', pickupConfirmedAt: new Date() }, 'PICKUP')).toBe('ALREADY_CONFIRMED');
  });
  it('delivery needs the delivery proof first', () => {
    expect(confirmationState({ status: 'IN_TRANSIT', deliveryProofAt: null }, 'DELIVERY')).toBe('PROOF_MISSING');
    expect(confirmationState({ status: 'ARRIVED_DROPOFF', deliveryProofAt: new Date() }, 'DELIVERY')).toBe('ACCEPT');
    expect(confirmationState({ status: 'DELIVERED' }, 'DELIVERY')).toBe('ALREADY_CONFIRMED');
    expect(confirmationState({ status: 'CANCELLED' }, 'DELIVERY')).toBe('INVALID_STATE');
  });
});
