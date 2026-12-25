/**
 * Money on the wire is integer santim (1 ETB = 100 santim, design 5.10 / 8.1).
 * The screens show and accept ETB, so values are converted only at the API edge.
 */
export const santimToEtb = (santim: number | null | undefined): number =>
  typeof santim === 'number' && Number.isFinite(santim) ? santim / 100 : 0;

export const santimToEtbOrNull = (santim: number | null | undefined): number | null =>
  typeof santim === 'number' && Number.isFinite(santim) ? santim / 100 : null;

/** ETB entered by an admin -> integer santim (rounded to the nearest santim). */
export const etbToSantim = (etb: number | string | null | undefined): number => {
  const n = typeof etb === 'string' ? Number(etb) : etb;
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  return Math.round(n * 100);
};

/** Converts every numeric value of a { key: santim } map to ETB. */
export const mapSantimRecordToEtb = (rec: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (rec && typeof rec === 'object') {
    for (const [k, v] of Object.entries(rec as Record<string, unknown>)) {
      out[k] = typeof v === 'number' ? v / 100 : Number(v) / 100 || 0;
    }
  }
  return out;
};

export const mapEtbRecordToSantim = (rec: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (rec && typeof rec === 'object') {
    for (const [k, v] of Object.entries(rec as Record<string, unknown>)) out[k] = etbToSantim(v as number);
  }
  return out;
};
