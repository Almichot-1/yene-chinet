import { createHmac, timingSafeEqual } from 'crypto';
import axios from 'axios';
import { santimToEtbString } from '@yc/contracts';
import { config } from '../../config';
import { logger } from '../../infra/messaging.module';

/**
 * Chapa client (ported from the old src/services/chapa.service.ts).
 * Chapa is called only from this service (design 3.2 rule 5). Card data never
 * touches Yene-Chinet (design 5.10).
 */
export interface ChapaInitInput {
  amountSantim: number;
  currency: string;
  txRef: string;
  returnUrl: string;
  callbackUrl: string;
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  title?: string;
}

export interface ChapaVerifyResult {
  /** success | failed | pending | ... (lowercased Chapa transaction status) */
  status: string;
  amount: string | number | null;
  currency: string | null;
  raw: Record<string, unknown>;
}

export interface ChapaRefundInput {
  amountSantim: number;
  reason?: string;
  reference: string;
}

export interface ChapaGateway {
  readonly mode: 'live' | 'mock';
  initialize(input: ChapaInitInput): Promise<{ checkoutUrl: string; raw: Record<string, unknown> }>;
  /** Chapa GET /transaction/verify/:tx_ref. Returns null when Chapa does not know the tx_ref. */
  verify(txRef: string): Promise<ChapaVerifyResult | null>;
  refund(txRef: string, input: ChapaRefundInput): Promise<{ status: 'success' | 'not_found'; raw: Record<string, unknown> }>;
}

export class ChapaError extends Error {
  constructor(message: string, public readonly httpStatus?: number, public readonly body?: unknown) {
    super(message);
    this.name = 'ChapaError';
  }
}

const isNotFound = (err: any): boolean => {
  const message = err?.response?.data?.message;
  return err?.response?.status === 404 || (typeof message === 'string' && /transaction not found/i.test(message));
};

export class LiveChapaGateway implements ChapaGateway {
  readonly mode = 'live' as const;
  private readonly http = axios.create({ baseURL: config.CHAPA_API_BASE_URL, timeout: config.CHAPA_TIMEOUT_MS });

  private headers() {
    return { Authorization: `Bearer ${config.CHAPA_SECRET_KEY}`, 'Content-Type': 'application/json' };
  }

  async initialize(input: ChapaInitInput) {
    try {
      const res = await this.http.post(
        '/transaction/initialize',
        {
          amount: santimToEtbString(input.amountSantim),
          currency: input.currency,
          tx_ref: input.txRef,
          return_url: input.returnUrl,
          callback_url: input.callbackUrl,
          first_name: input.firstName,
          last_name: input.lastName,
          email: input.email,
          ...(input.phone ? { phone_number: input.phone.replace(/^\+251/, '0') } : {}),
          customization: { title: input.title ?? 'YeneChinet' },
        },
        { headers: this.headers() },
      );
      const checkoutUrl = res.data?.data?.checkout_url;
      if (res.data?.status !== 'success' || !checkoutUrl) {
        throw new ChapaError(`Chapa init returned ${res.data?.status}: ${res.data?.message}`, res.status, res.data);
      }
      return { checkoutUrl, raw: { status: res.data.status, message: res.data.message } };
    } catch (err: any) {
      if (err instanceof ChapaError) throw err;
      logger.error({ status: err?.response?.status, data: err?.response?.data }, 'Chapa initialize failed');
      throw new ChapaError('Chapa initialize failed', err?.response?.status, err?.response?.data);
    }
  }

  async verify(txRef: string): Promise<ChapaVerifyResult | null> {
    try {
      const res = await this.http.get(`/transaction/verify/${encodeURIComponent(txRef)}`, { headers: this.headers() });
      const d = res.data?.data ?? {};
      return {
        status: String(d.status ?? res.data?.status ?? '').toLowerCase(),
        amount: d.amount ?? null,
        currency: d.currency ?? null,
        raw: { status: res.data?.status, message: res.data?.message, data: { tx_ref: d.tx_ref, status: d.status, amount: d.amount, currency: d.currency } },
      };
    } catch (err: any) {
      if (isNotFound(err)) return null;
      throw new ChapaError('Chapa verify failed', err?.response?.status, err?.response?.data);
    }
  }

  async refund(txRef: string, input: ChapaRefundInput) {
    try {
      const res = await this.http.post(
        `/refund/${encodeURIComponent(txRef)}`,
        { amount: santimToEtbString(input.amountSantim), reason: input.reason, reference: input.reference },
        { headers: this.headers() },
      );
      if (res.data?.status !== 'success') throw new ChapaError(`Chapa refund returned ${res.data?.status}`, res.status, res.data);
      return { status: 'success' as const, raw: { status: res.data.status, message: res.data.message, data: res.data.data ?? null } };
    } catch (err: any) {
      if (err instanceof ChapaError) throw err;
      if (isNotFound(err)) return { status: 'not_found' as const, raw: { message: 'Transaction not found' } };
      throw new ChapaError('Chapa refund failed', err?.response?.status, err?.response?.data);
    }
  }
}

/**
 * Local demo mode (CHAPA_MODE=mock; refused in production by config.ts).
 * The checkout URL points at our own public callback, which "verifies"
 * successfully with the stored amount, so the full saga runs without Chapa.
 */
export class MockChapaGateway implements ChapaGateway {
  readonly mode = 'mock' as const;

  constructor(private readonly lookup: (txRef: string) => Promise<{ amountSantim: number; currency: string } | null>) {}

  async initialize(input: ChapaInitInput) {
    const checkoutUrl = `${input.returnUrl}${input.returnUrl.includes('?') ? '&' : '?'}mock=1`;
    return { checkoutUrl, raw: { status: 'success', message: 'mock checkout' } };
  }

  async verify(txRef: string): Promise<ChapaVerifyResult | null> {
    const found = await this.lookup(txRef);
    if (!found) return null;
    return {
      status: 'success',
      amount: santimToEtbString(found.amountSantim),
      currency: found.currency,
      raw: { status: 'success', message: 'mock verify', data: { tx_ref: txRef } },
    };
  }

  async refund() {
    return { status: 'success' as const, raw: { status: 'success', message: 'mock refund' } };
  }
}

/**
 * Webhook signature check (old verifyWebhookSignature, constant-time).
 * Chapa sends `x-chapa-signature` (HMAC-SHA256 of the raw body) and/or
 * `chapa-signature`. Either header matching passes; anything else fails closed.
 */
export function verifyChapaSignature(rawBody: string, headers: Record<string, unknown>, secret: string | undefined): boolean {
  if (!secret || !rawBody) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  const candidates = [headers['x-chapa-signature'], headers['chapa-signature']].filter(
    (v): v is string => typeof v === 'string' && v.length > 0,
  );
  for (const sig of candidates) {
    try {
      const given = Buffer.from(sig.trim(), 'hex');
      if (given.length === expected.length && timingSafeEqual(given, expected)) return true;
    } catch {
      /* malformed hex */
    }
  }
  return false;
}

export const webhookSecret = (): string | undefined => config.CHAPA_WEBHOOK_SECRET || config.CHAPA_SECRET_KEY;
