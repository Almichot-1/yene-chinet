import { describe, expect, it } from 'vitest';
import { etbToSantim, mapEtbRecordToSantim, mapSantimRecordToEtb, santimToEtb, santimToEtbOrNull } from './money';

describe('money helpers (santim on the wire, ETB on screen)', () => {
  it('converts santim to ETB', () => {
    expect(santimToEtb(1850000)).toBe(18500);
    expect(santimToEtb(null)).toBe(0);
    expect(santimToEtbOrNull(undefined)).toBeNull();
  });

  it('converts ETB input to integer santim', () => {
    expect(etbToSantim(1234.56)).toBe(123456);
    expect(etbToSantim('0.3')).toBe(30);
    expect(etbToSantim('abc')).toBe(0);
    expect(Number.isInteger(etbToSantim(0.1 + 0.2))).toBe(true);
  });

  it('maps santim records both ways', () => {
    expect(mapSantimRecordToEtb({ fragile: 30000 })).toEqual({ fragile: 300 });
    expect(mapEtbRecordToSantim({ fragile: 300 })).toEqual({ fragile: 30000 });
  });
});
