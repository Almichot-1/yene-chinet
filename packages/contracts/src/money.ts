/**
 * Money helpers (design Sections 5.10 and 7.3).
 * All amounts are integers in santim (1 ETB = 100 santim). Never use floats
 * for stored money. The only float input allowed is an ETB value coming from
 * an old record or a provider, converted once with `etbToSantim`.
 */
export const CURRENCY = 'ETB' as const;
export const SANTIM_PER_ETB = 100;

export type Santim = number;

export function assertSantim(value: number, label = 'amount'): Santim {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${label} must be an integer number of santim, got ${value}`);
  }
  return value;
}

/** ETB (possibly fractional, e.g. 1234.56) -> santim, rounded half away from zero. */
export function etbToSantim(etb: number | string | null | undefined): Santim {
  if (etb === null || etb === undefined || etb === '') return 0;
  const n = typeof etb === 'string' ? Number(etb) : etb;
  if (!Number.isFinite(n)) throw new TypeError(`Invalid ETB amount: ${etb}`);
  const sign = n < 0 ? -1 : 1;
  // Work on a string to avoid 0.1+0.2 style drift (e.g. 1.005 ETB).
  const [whole, frac = ''] = Math.abs(n).toFixed(6).split('.');
  const cents = Number(whole) * 100 + Number(frac.slice(0, 2));
  const roundUp = Number(frac.slice(2, 3)) >= 5 ? 1 : 0;
  return sign * (cents + roundUp);
}

/** santim -> ETB number (for display / provider APIs only). */
export function santimToEtb(santim: Santim): number {
  assertSantim(santim);
  return santim / SANTIM_PER_ETB;
}

/** santim -> "1234.56" string, the form Chapa expects. */
export function santimToEtbString(santim: Santim): string {
  assertSantim(santim);
  const sign = santim < 0 ? '-' : '';
  const abs = Math.abs(santim);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Round santim to the nearest whole ETB (design pricing rule 8: round to nearest 1 ETB). */
export function roundToWholeEtb(santim: Santim): Santim {
  assertSantim(santim);
  const sign = santim < 0 ? -1 : 1;
  return sign * Math.round(Math.abs(santim) / 100) * 100;
}

/** Percentage of an amount in santim, using basis points to stay in integers. 15% = 1500 bps. */
export function percentOf(santim: Santim, basisPoints: number): Santim {
  assertSantim(santim);
  return Math.round((santim * basisPoints) / 10_000);
}

/** Rate (e.g. 0.15) -> basis points (1500). */
export function rateToBps(rate: number): number {
  return Math.round(rate * 10_000);
}

export function sumSantim(values: Santim[]): Santim {
  return values.reduce((acc, v) => acc + assertSantim(v), 0);
}

export interface Money {
  amountSantim: Santim;
  currency: typeof CURRENCY;
}

export const money = (amountSantim: Santim): Money => ({ amountSantim: assertSantim(amountSantim), currency: CURRENCY });
