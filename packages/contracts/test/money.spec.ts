import { etbToSantim, santimToEtbString, roundToWholeEtb, percentOf, rateToBps, assertSantim } from '../src/money';
import { toErrorBody, ApiError } from '../src/errors';
import { z } from 'zod';

describe('money', () => {
  it('converts ETB floats to integer santim without drift', () => {
    expect(etbToSantim(1234.56)).toBe(123456);
    expect(etbToSantim(0.1 + 0.2)).toBe(30);
    expect(etbToSantim(1.005)).toBe(101);
    expect(etbToSantim('18500')).toBe(1850000);
    expect(etbToSantim(-2.5)).toBe(-250);
    expect(etbToSantim(null)).toBe(0);
  });
  it('formats santim for Chapa', () => {
    expect(santimToEtbString(1850000)).toBe('18500.00');
    expect(santimToEtbString(105)).toBe('1.05');
  });
  it('rounds to the nearest whole ETB (pricing rule 8)', () => {
    expect(roundToWholeEtb(123449)).toBe(123400);
    expect(roundToWholeEtb(123450)).toBe(123500);
  });
  it('computes VAT 15% in basis points', () => {
    expect(rateToBps(0.15)).toBe(1500);
    expect(percentOf(100000, 1500)).toBe(15000);
  });
  it('rejects floats as santim', () => {
    expect(() => assertSantim(10.5)).toThrow();
  });
});

describe('error format', () => {
  it('formats ApiError in the design shape', () => {
    const { status, body } = toErrorBody(ApiError.conflict('Taken', 'OFFER_ALREADY_TAKEN', { offerId: 'off_1' }), 'req_1');
    expect(status).toBe(409);
    expect(body).toEqual({ error: { code: 'OFFER_ALREADY_TAKEN', message: 'Taken', details: { offerId: 'off_1' }, requestId: 'req_1' } });
  });
  it('maps zod errors to 400 VALIDATION_ERROR', () => {
    const r = z.object({ a: z.string() }).safeParse({});
    const { status, body } = toErrorBody((r as any).error);
    expect(status).toBe(400);
    expect(body.error.code).toBe('VALIDATION_ERROR');
  });
  it('maps Prisma P2002 to 409', () => {
    expect(toErrorBody({ code: 'P2002', meta: { target: ['phone'] } }).status).toBe(409);
  });
});
