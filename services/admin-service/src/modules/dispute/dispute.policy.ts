import { ApiError, DisputeDecision, DisputeStatus, OrderStatus } from '@yc/contracts';

/** Old reason keys (old app + admin-web): payment, service, damage, other. */
export const DEFAULT_DISPUTE_REASONS: { code: string; label: string; sortOrder: number }[] = [
  { code: 'payment', label: 'Payment problem', sortOrder: 1 },
  { code: 'service', label: 'Service problem', sortOrder: 2 },
  { code: 'damage', label: 'Damaged, delayed or lost cargo', sortOrder: 3 },
  { code: 'other', label: 'Other', sortOrder: 4 },
];

export const OPEN_DISPUTE_STATUSES: string[] = [DisputeStatus.OPEN, DisputeStatus.ASSIGNED, DisputeStatus.ESCALATED];
export const FINAL_DISPUTE_STATUSES: string[] = [DisputeStatus.RESOLVED, DisputeStatus.CLOSED];

/** Design 5.12: disputes are allowed in PICKED_UP, IN_TRANSIT, DELIVERED (within 48 hours), or DISPUTED. */
export const DISPUTABLE_ORDER_STATUSES: string[] = [
  OrderStatus.PICKED_UP,
  OrderStatus.IN_TRANSIT,
  OrderStatus.DELIVERED,
  OrderStatus.DISPUTED,
];

export interface OpenDisputeCheck {
  orderStatus: string;
  /** When the order was delivered (trip delivered/confirmed time). Needed for DELIVERED. */
  deliveredAt: Date | null;
  now: Date;
  windowHours: number;
  isCustomer: boolean;
  isDriver: boolean;
  hasOpenDisputeByOpener: boolean;
  reasonCode: string;
  validReasons: string[];
}

/** Returns the role of the opener. Throws the right ApiError when a rule fails. */
export function assertCanOpenDispute(c: OpenDisputeCheck): 'CUSTOMER' | 'DRIVER' {
  if (!c.isCustomer && !c.isDriver) throw ApiError.forbidden('You are not a party to this order', 'NOT_ORDER_PARTY');
  if (!c.validReasons.includes(c.reasonCode)) {
    throw ApiError.badRequest(`Unknown dispute reason "${c.reasonCode}"`, { allowed: c.validReasons }, 'INVALID_DISPUTE_REASON');
  }
  if (!DISPUTABLE_ORDER_STATUSES.includes(c.orderStatus)) {
    throw ApiError.unprocessable(`A dispute cannot be opened while the order is ${c.orderStatus}`, 'DISPUTE_NOT_ALLOWED', {
      orderStatus: c.orderStatus,
      allowed: DISPUTABLE_ORDER_STATUSES,
    });
  }
  if (c.orderStatus === OrderStatus.DELIVERED) {
    const anchor = c.deliveredAt;
    if (anchor && c.now.getTime() > anchor.getTime() + c.windowHours * 3_600_000) {
      // Old backend answered 410 Gone for an expired window; kept.
      throw ApiError.gone(
        `The ${c.windowHours}-hour dispute window for this order has closed. Contact support if you still need help.`,
        'DISPUTE_WINDOW_CLOSED',
      );
    }
  }
  if (c.hasOpenDisputeByOpener) {
    throw ApiError.conflict('You already have an open dispute on this order.', 'DISPUTE_ALREADY_OPEN');
  }
  return c.isCustomer ? 'CUSTOMER' : 'DRIVER';
}

export interface ResolutionInput {
  decision: string;
  refundSantim?: number | null;
  driverAdjustmentSantim?: number | null;
}

export interface ResolutionAmounts {
  decision: DisputeDecision;
  refundSantim: number;
  driverAdjustmentSantim: number;
}

/**
 * Validates a resolution and fills defaults (design 5.12: decision, refund amount,
 * driver earning adjustment).
 * - REFUND_CUSTOMER: refund defaults to the order total; driver adjustment defaults
 *   to minus the driver earning (full reversal of the credit).
 * - PARTIAL: 0 < refund < total; driver adjustment as given (default 0).
 * - PAY_DRIVER / CLOSE: no refund; driver adjustment as given (default 0; negative not allowed for PAY_DRIVER).
 */
export function computeResolution(
  input: ResolutionInput,
  order: { totalSantim: number | null; driverEarningSantim: number | null },
): ResolutionAmounts {
  const decision = input.decision as DisputeDecision;
  if (!Object.values(DisputeDecision).includes(decision)) {
    throw ApiError.badRequest('decision must be REFUND_CUSTOMER, PAY_DRIVER, PARTIAL or CLOSE', undefined, 'INVALID_DECISION');
  }
  const total = order.totalSantim ?? null;
  const intOrNull = (v: number | null | undefined, label: string) => {
    if (v === null || v === undefined) return null;
    if (!Number.isSafeInteger(v)) throw ApiError.badRequest(`${label} must be an integer number of santim`);
    return v;
  };
  const refund = intOrNull(input.refundSantim, 'refundSantim');
  const adj = intOrNull(input.driverAdjustmentSantim, 'driverAdjustmentSantim');

  switch (decision) {
    case DisputeDecision.REFUND_CUSTOMER: {
      const amount = refund ?? total;
      if (amount === null || amount <= 0) throw ApiError.badRequest('refundSantim is required (order total unknown)', undefined, 'REFUND_AMOUNT_REQUIRED');
      if (total !== null && amount > total) throw ApiError.unprocessable('Refund cannot exceed the order total', 'REFUND_EXCEEDS_TOTAL');
      return { decision, refundSantim: amount, driverAdjustmentSantim: adj ?? -(order.driverEarningSantim ?? 0) };
    }
    case DisputeDecision.PARTIAL: {
      if (refund === null || refund <= 0) throw ApiError.badRequest('refundSantim must be greater than 0 for PARTIAL', undefined, 'REFUND_AMOUNT_REQUIRED');
      if (total !== null && refund >= total) throw ApiError.unprocessable('A partial refund must be less than the order total', 'REFUND_EXCEEDS_TOTAL');
      return { decision, refundSantim: refund, driverAdjustmentSantim: adj ?? 0 };
    }
    case DisputeDecision.PAY_DRIVER: {
      if (refund) throw ApiError.unprocessable('PAY_DRIVER does not refund the customer', 'REFUND_NOT_ALLOWED');
      if (adj !== null && adj < 0) throw ApiError.unprocessable('PAY_DRIVER cannot reduce the driver earning', 'INVALID_ADJUSTMENT');
      return { decision, refundSantim: 0, driverAdjustmentSantim: adj ?? 0 };
    }
    default: {
      if (refund) throw ApiError.unprocessable('CLOSE does not refund the customer', 'REFUND_NOT_ALLOWED');
      return { decision: DisputeDecision.CLOSE, refundSantim: 0, driverAdjustmentSantim: adj ?? 0 };
    }
  }
}

/** Old admin-web PATCH /admin/disputes/:id {status} values mapped to new actions. */
export function mapLegacyDisputeStatus(status: string): 'assign' | 'close' | 'reopen' | 'noop' {
  switch (status) {
    case 'investigating':
    case 'ASSIGNED':
      return 'assign';
    case 'resolved':
    case 'rejected':
    case 'RESOLVED':
    case 'CLOSED':
      return 'close';
    case 'open':
    case 'OPEN':
      return 'reopen';
    default:
      return 'noop';
  }
}

/** Evidence keys must come from this dispute's upload prefix or the opener's pending prefix. */
export function isAllowedEvidenceKey(key: string, opts: { disputeId?: string; userId: string }): boolean {
  if (key.includes('..')) return false;
  if (opts.disputeId && key.startsWith(`disputes/${opts.disputeId}/`)) return true;
  return key.startsWith(`disputes/pending/${opts.userId.replace(/[^a-z0-9_-]/gi, '')}/`);
}
