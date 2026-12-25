import { Injectable } from '@nestjs/common';
import { PrismaService, Tx } from '../../infra/prisma.service';
import {
  LedgerLine,
  PLATFORM_ACCOUNT_TYPES,
  PlatformAccount,
  assertBalanced,
  trialBalance,
  walletAccountCode,
  walletBalance,
} from './ledger.rules';

export type LedgerKind =
  | 'PAYMENT_CAPTURE'
  | 'DELIVERY_PAYOUT'
  | 'REFUND'
  | 'REVERSAL'
  | 'COMMISSION'
  | 'WITHDRAWAL_PAYOUT'
  | 'ADJUSTMENT';

export interface PostInput {
  kind: LedgerKind;
  /** Business key; one posting per reference (idempotency). */
  reference: string;
  lines: LedgerLine[];
  orderId?: string | null;
  paymentId?: string | null;
  holdStatus?: 'HELD' | 'RELEASED' | null;
  reversesId?: string | null;
  description?: string | null;
  createdBy?: string | null;
}

export interface PostResult {
  transactionId: string;
  duplicate: boolean;
}

type Db = Tx | PrismaService;

/** Persists balanced postings. Entries are never updated or deleted. */
@Injectable()
export class LedgerService {
  constructor(private readonly prisma: PrismaService) {}

  /** Platform account rows are created on first use. */
  async accountId(db: Db, code: string): Promise<string> {
    const existing = await db.ledgerAccount.findUnique({ where: { code } });
    if (existing) return existing.id;
    if (code.startsWith('WALLET:')) {
      const wallet = await this.ensureWallet(db, code.slice('WALLET:'.length));
      return wallet.ledgerAccountId;
    }
    const type = PLATFORM_ACCOUNT_TYPES[code as PlatformAccount];
    if (!type) throw new Error(`Unknown ledger account ${code}`);
    const created = await db.ledgerAccount.create({ data: { code, type, name: code.replace(/_/g, ' ').toLowerCase() } });
    return created.id;
  }

  async ensureWallet(db: Db, userId: string) {
    const existing = await db.wallet.findUnique({ where: { userId } });
    if (existing) return existing;
    const code = walletAccountCode(userId);
    let account = await db.ledgerAccount.findUnique({ where: { code } });
    if (!account) {
      account = await db.ledgerAccount.create({ data: { code, type: 'LIABILITY', name: `wallet ${userId}`, ownerUserId: userId } });
    }
    return db.wallet.create({ data: { userId, ledgerAccountId: account.id, currency: 'ETB', balanceSantim: 0 } });
  }

  /**
   * Writes one balanced transaction and its entries, and moves the cached
   * wallet balances in the same DB transaction. A repeated reference returns
   * the first posting (`duplicate: true`) and writes nothing.
   */
  async post(db: Db, input: PostInput): Promise<PostResult> {
    assertBalanced(input.lines);
    const existing = await db.ledgerTransaction.findUnique({ where: { reference: input.reference } });
    if (existing) return { transactionId: existing.id, duplicate: true };

    const tx = await db.ledgerTransaction.create({
      data: {
        kind: input.kind,
        reference: input.reference,
        orderId: input.orderId ?? null,
        paymentId: input.paymentId ?? null,
        holdStatus: input.holdStatus ?? null,
        reversesId: input.reversesId ?? null,
        description: input.description ?? null,
        createdBy: input.createdBy ?? null,
      },
    });
    const walletDeltas = new Map<string, number>();
    for (const line of input.lines) {
      const accountId = await this.accountId(db, line.account);
      await db.ledgerEntry.create({
        data: { transactionId: tx.id, accountId, direction: line.direction, amountSantim: line.amountSantim },
      });
      if (line.account.startsWith('WALLET:')) {
        const userId = line.account.slice('WALLET:'.length);
        walletDeltas.set(userId, (walletDeltas.get(userId) ?? 0) + (line.direction === 'CREDIT' ? line.amountSantim : -line.amountSantim));
      }
    }
    for (const [userId, delta] of walletDeltas) {
      if (delta !== 0) await db.wallet.update({ where: { userId }, data: { balanceSantim: { increment: delta } } });
    }
    return { transactionId: tx.id, duplicate: false };
  }

  /** Lines of an existing transaction, with account codes. */
  async linesOf(db: Db, transactionId: string): Promise<LedgerLine[]> {
    const entries = await db.ledgerEntry.findMany({ where: { transactionId }, orderBy: { createdAt: 'asc' } });
    const lines: LedgerLine[] = [];
    for (const e of entries) {
      const account = await db.ledgerAccount.findUnique({ where: { id: e.accountId } });
      lines.push({ account: account!.code, direction: e.direction as 'DEBIT' | 'CREDIT', amountSantim: e.amountSantim });
    }
    return lines;
  }

  /** Wallet balance as the sum of posted entries (source of truth). */
  async walletBalanceFromEntries(db: Db, userId: string): Promise<number> {
    const wallet = await db.wallet.findUnique({ where: { userId } });
    if (!wallet) return 0;
    const [credits, debits] = await Promise.all([
      db.ledgerEntry.aggregate({ where: { accountId: wallet.ledgerAccountId, direction: 'CREDIT' }, _sum: { amountSantim: true } }),
      db.ledgerEntry.aggregate({ where: { accountId: wallet.ledgerAccountId, direction: 'DEBIT' }, _sum: { amountSantim: true } }),
    ]);
    return (credits._sum.amountSantim ?? 0) - (debits._sum.amountSantim ?? 0);
  }

  /** Driver credit still held because of an open dispute. */
  async heldSantim(db: Db, userId: string): Promise<number> {
    const wallet = await db.wallet.findUnique({ where: { userId } });
    if (!wallet) return 0;
    const held = await db.ledgerTransaction.findMany({ where: { holdStatus: 'HELD' } });
    if (!held.length) return 0;
    const entries = await db.ledgerEntry.findMany({
      where: { accountId: wallet.ledgerAccountId, transactionId: { in: held.map((t: { id: string }) => t.id) } },
    });
    return Math.max(0, walletBalance(entries));
  }

  /** Nightly job: rebuild cached balance_santim from entries; returns wallets fixed. */
  async rebuildWalletBalances(): Promise<{ checked: number; fixed: number }> {
    const wallets = await this.prisma.wallet.findMany({});
    let fixed = 0;
    for (const w of wallets) {
      const actual = await this.walletBalanceFromEntries(this.prisma, w.userId);
      if (actual !== w.balanceSantim) {
        await this.prisma.wallet.update({ where: { userId: w.userId }, data: { balanceSantim: actual } });
        fixed += 1;
      }
    }
    return { checked: wallets.length, fixed };
  }

  async trialBalance() {
    const accounts = await this.prisma.ledgerAccount.findMany({});
    const codeById = new Map<string, string>(accounts.map((a: { id: string; code: string }) => [a.id, a.code]));
    const entries = await this.prisma.ledgerEntry.findMany({});
    return trialBalance(
      entries.map((e: { accountId: string; direction: string; amountSantim: number }) => ({
        code: codeById.get(e.accountId) ?? e.accountId,
        direction: e.direction,
        amountSantim: e.amountSantim,
      })),
    );
  }
}
