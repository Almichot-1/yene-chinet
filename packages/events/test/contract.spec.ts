import { readFileSync } from 'fs';
import { join } from 'path';
import { EVENT_SCHEMAS, EventTypes, EVENT_TOPIC, validateEventPayload } from '../src';

describe('event contracts (asyncapi.yaml <-> catalog)', () => {
  const asyncapi = readFileSync(join(__dirname, '..', 'asyncapi.yaml'), 'utf8');

  it('has a schema and an AsyncAPI message for every event type', () => {
    for (const t of Object.values(EventTypes)) {
      expect(EVENT_SCHEMAS[t]).toBeDefined();
      expect(asyncapi).toContain(`name: ${t}`);
      expect(asyncapi).toContain(`address: ${EVENT_TOPIC[t]}`);
    }
  });

  it('accepts a valid payment.succeeded payload', () => {
    expect(validateEventPayload('payment.succeeded', { paymentId: 'p', orderId: 'o', amountSantim: 1850000, txRef: 'yc-o-1' })).toEqual([]);
  });

  it('rejects missing required fields and float santim', () => {
    const errs = validateEventPayload('payment.succeeded', { paymentId: 'p', amountSantim: 18500.5, txRef: 'x' });
    expect(errs).toEqual(expect.arrayContaining(['orderId is required', 'amountSantim must be an integer (santim)']));
  });

  it('checks enums and nested objects', () => {
    expect(validateEventPayload('admin.dispute_resolved', { disputeId: 'd', orderId: 'o', decision: 'MAYBE', refundSantim: 0 })[0]).toMatch(/decision must be one of/);
    expect(validateEventPayload('order.matching_requested', { orderId: 'o', pickup: { lat: 9 } })[0]).toMatch(/pickup.lng is required/);
  });
});

describe('minimalEventPayload', () => {
  it('builds payloads that pass validation for every event', () => {
    const { minimalEventPayload } = require('../src');
    for (const t of Object.values(EventTypes)) expect(validateEventPayload(t, minimalEventPayload(t))).toEqual([]);
  });
});
