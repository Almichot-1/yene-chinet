import { describe, expect, it } from 'vitest';
import type { DisputeItem } from '../types/admin';
import {
  complainantRole,
  disputeReasonLabel,
  isPlatformResponsible,
  tripParticipants,
} from './disputes';

const DRIVER_ID = '11111111-1111-1111-1111-111111111111';

const driverUser = {
  id: DRIVER_ID,
  fullName: 'Dagi Driv',
  phone: '+251928282828',
  email: 'driver@test.com',
};

const customerUser = {
  id: '22222222-2222-2222-2222-222222222222',
  fullName: 'Dagi Cust',
  phone: '+251917171717',
  email: 'customer@test.com',
};

function makeDispute(overrides: Partial<DisputeItem> = {}): DisputeItem {
  return {
    id: '4bc44757-a967-461f-8382-015e061f4a69',
    tripId: '33333333-3333-3333-3333-333333333333',
    driverId: DRIVER_ID,
    customerId: customerUser.id,
    openedById: DRIVER_ID,
    openedByRole: 'DRIVER',
    reason: 'payment',
    status: 'OPEN',
    createdAt: '2026-10-03T05:13:23.600Z',
    updatedAt: '2026-10-03T05:13:23.600Z',
    driver: driverUser,
    customer: customerUser,
    openedBy: driverUser,
    ...overrides,
  };
}

describe('isPlatformResponsible', () => {
  it('is true for a driver-filed payment claim', () => {
    // The exact reported case: a driver disputing money that never arrived.
    expect(isPlatformResponsible(makeDispute())).toBe(true);
  });

  it('is false for a customer-filed payment claim', () => {
    expect(
      isPlatformResponsible(
        makeDispute({ openedByRole: 'CUSTOMER', openedById: customerUser.id }),
      ),
    ).toBe(false);
  });

  it('is false for a driver-filed non-payment claim', () => {
    for (const reason of ['service', 'damage', 'other']) {
      expect(isPlatformResponsible(makeDispute({ reason }))).toBe(false);
    }
  });

  it('recovers a driver complainant from openedById when the role is missing', () => {
    // Legacy rows carry no openedByRole, so attribution has to fall back to
    // matching the trip driver.
    expect(
      isPlatformResponsible(makeDispute({ openedByRole: null })),
    ).toBe(true);
  });

  it('does not guess when the complainant cannot be recovered', () => {
    expect(
      isPlatformResponsible(makeDispute({ openedByRole: null, openedById: null })),
    ).toBe(false);
  });

  it('matches the payment key case and whitespace insensitively', () => {
    expect(isPlatformResponsible(makeDispute({ reason: '  PAYMENT  ' }))).toBe(true);
  });

  it('does not guess at a legacy packed reason', () => {
    // "Payment: goods crushed" is a payment word in a service complaint.
    // Over-attributing the debtor is worse than omitting the hint.
    expect(isPlatformResponsible(makeDispute({ reason: 'Payment: goods crushed' }))).toBe(
      false,
    );
  });

  it('is false for an empty or missing reason', () => {
    expect(isPlatformResponsible(makeDispute({ reason: '' }))).toBe(false);
    expect(isPlatformResponsible(makeDispute({ reason: '   ' }))).toBe(false);
  });
});

describe('tripParticipants', () => {
  it('returns both trip parties rather than a single respondent', () => {
    const parties = tripParticipants(makeDispute());

    expect(parties.map((p) => p.label)).toEqual(['Driver', 'Customer']);
    expect(parties.map((p) => p.name)).toEqual(['Dagi Driv', 'Dagi Cust']);
  });

  it('still returns the customer when a driver opened the dispute', () => {
    // The regression: the customer must remain reachable for context even
    // though the customer is not the debtor.
    const parties = tripParticipants(makeDispute());

    expect(parties).toContainEqual({
      label: 'Customer',
      name: 'Dagi Cust',
      phone: '+251917171717',
    });
  });

  it('omits a party the payload does not carry', () => {
    const parties = tripParticipants(makeDispute({ customer: null }));

    expect(parties.map((p) => p.label)).toEqual(['Driver']);
  });

  it('falls back to the role name when fullName is blank', () => {
    const parties = tripParticipants(
      makeDispute({ driver: { ...driverUser, fullName: '' } }),
    );

    expect(parties[0].name).toBe('Driver');
  });

  it('renders a dash when the phone is missing', () => {
    const parties = tripParticipants(
      makeDispute({ customer: { ...customerUser, phone: '' } }),
    );

    expect(parties[1].phone).toBe('—');
  });
});

describe('complainantRole (unchanged behaviour)', () => {
  it('reads the persisted role', () => {
    expect(complainantRole(makeDispute())).toBe('driver');
  });

  it('falls back to matching the trip driver', () => {
    expect(complainantRole(makeDispute({ openedByRole: null }))).toBe('driver');
  });

  it('reports unknown rather than guessing a customer', () => {
    expect(complainantRole(makeDispute({ openedByRole: null, openedById: null }))).toBe(
      'unknown',
    );
  });
});

describe('disputeReasonLabel (unchanged behaviour)', () => {
  it('translates known category keys', () => {
    expect(disputeReasonLabel('payment')).toBe('Payment Issue');
  });

  it('renders a legacy packed reason verbatim so evidence is never hidden', () => {
    expect(disputeReasonLabel('Item delivered with minor scratches')).toBe(
      'Item delivered with minor scratches',
    );
  });

  it('labels a missing reason as unspecified', () => {
    expect(disputeReasonLabel(null)).toBe('Unspecified');
    expect(disputeReasonLabel('  ')).toBe('Unspecified');
  });
});