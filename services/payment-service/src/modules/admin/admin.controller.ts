import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ApiError, Idempotent, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { PrismaService } from '../../infra/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { ReconciliationService } from '../payments/reconciliation.service';
import { LedgerService } from '../wallet/ledger.service';
import { WalletService } from '../wallet/wallet.service';

const approveSchema = z.object({
  reference: z.string().trim().max(120).optional(),
  bankReference: z.string().trim().max(120).optional(),
  transactionId: z.string().trim().max(120).optional(),
});
const rejectSchema = z.object({ reason: z.string().trim().min(1).max(500) });
/** Old PATCH /admin/withdrawals/:id */
const reviewSchema = z.object({
  status: z.enum(['approved', 'rejected', 'paid', 'APPROVED', 'REJECTED', 'PAID']),
  bankReference: z.string().trim().max(120).optional(),
  transactionId: z.string().trim().max(120).optional(),
  rejectionReason: z.string().trim().max(500).optional(),
});
const adjustmentSchema = z.object({
  userId: z.string().uuid(),
  amountSantim: z.number().int().positive(),
  type: z.enum(['credit', 'debit']),
  reason: z.string().trim().min(3).max(500),
  category: z.string().trim().max(40).optional(),
});
const oldAdjustSchema = z.object({
  amountSantim: z.number().int().positive(),
  type: z.enum(['credit', 'debit']),
  category: z.string().trim().max(40).optional(),
  description: z.string().trim().min(3).max(500),
});

/** Admin endpoints owned by Payment and Wallet (design 5.10); the gateway routes /admin/{payments,wallets,withdrawals,ledger,transactions} here. */
@Controller('admin')
@Roles('ADMIN')
export class PaymentAdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly ledger: LedgerService,
    private readonly recon: ReconciliationService,
  ) {}

  @Get('payments')
  async listPayments(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const where: any = {};
    if (q.status) where.status = q.status.toUpperCase();
    if (q.orderId) where.orderId = q.orderId;
    if (q.customerId) where.customerId = q.customerId;
    if (q.from || q.to) where.createdAt = { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) };
    const [rows, total] = await Promise.all([
      this.prisma.payment.findMany({ where, orderBy: { createdAt: 'desc' }, skip: page.skip, take: page.take }),
      this.prisma.payment.count({ where }),
    ]);
    return paged(rows.map((p: any) => this.payments.view(p)), { page: page.page, limit: page.limit, total });
  }

  @Get('payments/reconciliation')
  async reconciliation(@Query('limit') limit?: string) {
    return ok(await this.recon.report(Math.min(Number(limit) || 30, 100)));
  }

  /** Old POST /admin/payments/:id/sync — re-verify with Chapa. */
  @Post('payments/:id/sync')
  @HttpCode(200)
  async sync(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.payments.sync(id), 'Payment synced');
  }

  @Get('wallets')
  async wallets(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.wallet.listWallets({ userId: q.userId, search: q.search ?? q.q }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Old POST /admin/wallets/:userId/adjust → design ledger adjustment (Super Admin, reason required). */
  @Post('wallets/:userId/adjust')
  @Roles('SUPER_ADMIN')
  @Idempotent({ required: false })
  async oldAdjust(@Param('userId', new ParseUUIDPipe()) userId: string, @Body(zod(oldAdjustSchema)) body: z.infer<typeof oldAdjustSchema>, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(
      await this.wallet.adjust({ userId, amountSantim: body.amountSantim, type: body.type, reason: body.description, category: body.category, idempotencyKey: req.headers['idempotency-key'] ?? null }, user.id),
      'Wallet adjusted',
    );
  }

  @Post('ledger/adjustment')
  @Roles('SUPER_ADMIN')
  @Idempotent()
  async adjustment(@Body(zod(adjustmentSchema)) body: z.infer<typeof adjustmentSchema>, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(await this.wallet.adjust({ ...body, idempotencyKey: req.headers['idempotency-key'] }, user.id), 'Ledger adjusted');
  }

  @Get('ledger/trial-balance')
  async trialBalance() {
    return ok(await this.ledger.trialBalance());
  }

  /** Old GET /admin/transactions — wallet ledger entries. */
  @Get('transactions')
  async transactions(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.wallet.listEntries({ userId: q.userId, walletId: q.walletId, type: q.type, kind: q.kind ?? q.category }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('withdrawals')
  async withdrawals(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.wallet.listWithdrawals({ status: q.status, userId: q.userId }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Approve = record the payout reference and mark PAID (design 5.10). */
  @Post('withdrawals/:id/approve')
  @HttpCode(200)
  async approve(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(approveSchema)) body: z.infer<typeof approveSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.wallet.approveWithdrawal(id, user.id, body, 'PAID'), 'Withdrawal approved and paid');
  }

  @Post('withdrawals/:id/reject')
  @HttpCode(200)
  async reject(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(rejectSchema)) body: z.infer<typeof rejectSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.wallet.rejectWithdrawal(id, user.id, body.reason), 'Withdrawal rejected');
  }

  /** Old two-step review: approved (money leaves) → paid; or rejected. */
  @Patch('withdrawals/:id')
  async review(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(reviewSchema)) body: z.infer<typeof reviewSchema>, @CurrentUser() user: AuthUser) {
    const status = body.status.toLowerCase();
    if (status === 'approved') return ok(await this.wallet.approveWithdrawal(id, user.id, body, 'APPROVED'));
    if (status === 'paid') {
      const w = await this.prisma.withdrawal.findUnique({ where: { id } });
      if (w?.status === 'PENDING') return ok(await this.wallet.approveWithdrawal(id, user.id, body, 'PAID'));
      return ok(await this.wallet.markPaid(id, user.id, body));
    }
    if (!body.rejectionReason) throw ApiError.badRequest('rejectionReason is required', undefined, 'REASON_REQUIRED');
    return ok(await this.wallet.rejectWithdrawal(id, user.id, body.rejectionReason));
  }
}
