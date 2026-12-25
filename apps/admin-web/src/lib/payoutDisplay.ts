/**
 * Presentation helpers for driver payout requests.
 *
 * A payout request carries one of two methods: a bank transfer or a mobile
 * money payout. Bank transfers are evidenced by a bank reference number, mobile
 * money payouts by the provider transaction ID, so the UI must label, prompt
 * for, and display the field matching the method.
 *
 * `isMobileMoneyPayout` mirrors the backend rule in
 * `admin.service.ts#reviewWithdrawal`: anything that is not explicitly
 * `mobile_money` is treated as a bank transfer, which keeps legacy rows that
 * predate the `method` column working.
 */

export const isMobileMoneyPayout = (method?: string | null): boolean =>
  method === 'mobile_money';

export const payoutMethodLabel = (method?: string | null): string =>
  isMobileMoneyPayout(method) ? 'Mobile Money' : 'Bank Transfer';

/** Label for the reference input, matching the payout method. */
export const payoutReferenceLabel = (method?: string | null): string =>
  isMobileMoneyPayout(method) ? 'Transaction ID' : 'Bank Reference Number';

/** Request payload field that carries the reference for this method. */
export const payoutReferenceField = (
  method?: string | null,
): 'transactionId' | 'bankReference' =>
  isMobileMoneyPayout(method) ? 'transactionId' : 'bankReference';

/** Placeholder for the reference input. */
export const payoutReferencePlaceholder = (method?: string | null): string =>
  isMobileMoneyPayout(method)
    ? 'e.g. TELB-8F2K-9911'
    : 'e.g. CBE-TX-998822';

/**
 * The reference actually recorded for this payout, preferring the field that
 * matches the method and falling back to the other so a mid-flight method
 * change never hides a reference that was already captured.
 */
export const payoutReference = (w: {
  method?: string | null;
  bankReference?: string | null;
  transactionId?: string | null;
}): string => {
  const preferred = isMobileMoneyPayout(w.method) ? w.transactionId : w.bankReference;
  const fallback = isMobileMoneyPayout(w.method) ? w.bankReference : w.transactionId;
  return (preferred || fallback || '').trim();
};

export interface PayoutAccountSummary {
  /** Primary line: the account number or mobile money phone number. */
  primary: string;
  /** Secondary line: account holder, when known. */
  secondary: string;
}

/**
 * Human-readable payout destination. Replaces the previous hardcoded
 * "CBE Account" placeholder, which mislabelled every mobile money payout.
 */
export const payoutAccountSummary = (w: {
  method?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  accountHolder?: string | null;
  phone?: string | null;
  bankDetails?: string | null;
}): PayoutAccountSummary => {
  if (isMobileMoneyPayout(w.method)) {
    const primary = (w.phone || '').trim() || (w.bankDetails || '').trim();
    return {
      primary: primary || 'No phone number',
      secondary: (w.accountHolder || '').trim(),
    };
  }

  const accountNumber = (w.accountNumber || '').trim();
  const bankName = (w.bankName || '').trim();
  const legacy = (w.bankDetails || '').trim();

  let primary = legacy;
  if (accountNumber) primary = bankName ? `${bankName} · ${accountNumber}` : accountNumber;
  else if (bankName) primary = bankName;

  return {
    primary: primary || 'No account details',
    secondary: (w.accountHolder || '').trim(),
  };
};