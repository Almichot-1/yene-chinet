import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Internal } from '@yc/auth-kit';
import { Idempotent, ok, zod } from '@yc/contracts';
import { z } from 'zod';
import { internalCheckoutSchema } from '../modules/payments/payments.dto';
import { PaymentsService } from '../modules/payments/payments.service';
import { ReconciliationService } from '../modules/payments/reconciliation.service';
import { WalletService } from '../modules/wallet/wallet.service';
import { withdrawalSchema } from '../modules/wallet/wallet.controller';

const internalWithdrawalSchema = withdrawalSchema.extend({ role: z.enum(['DRIVER', 'AGENT']).default('AGENT') });

/** Service-token routes (CONVENTIONS §7 payment-service). */
@Controller('internal')
@Internal()
export class InternalController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly recon: ReconciliationService,
  ) {}

  /** Order → Payment: start a Chapa checkout for the quoted amount (Idempotency-Key forwarded). */
  @Post('payments/checkout')
  @Idempotent({ required: false })
  async checkout(@Body(zod(internalCheckoutSchema)) body: z.infer<typeof internalCheckoutSchema>) {
    return ok(await this.payments.checkout(body));
  }

  @Get('payments/by-order/:orderId')
  async byOrder(@Param('orderId', new ParseUUIDPipe()) orderId: string) {
    return ok(await this.payments.byOrder(orderId));
  }

  @Get('payments/stats')
  async stats() {
    return ok(await this.recon.stats());
  }

  @Post('wallets/:userId/ensure')
  async ensure(@Param('userId', new ParseUUIDPipe()) userId: string) {
    const w = await this.wallet.ensure(userId);
    return ok({ walletId: w.id, userId: w.userId, balanceSantim: w.balanceSantim, currency: w.currency });
  }

  /** Supply → Payment: agent commission payout request (POST /agents/me/withdrawals). */
  @Post('wallets/:userId/withdrawals')
  @Idempotent({ required: false })
  async withdraw(@Param('userId', new ParseUUIDPipe()) userId: string, @Body(zod(internalWithdrawalSchema)) body: z.infer<typeof internalWithdrawalSchema>) {
    const { role, ...input } = body;
    return ok(await this.wallet.requestWithdrawal(userId, role, input));
  }
}
