import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { Idempotent, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { WalletService } from './wallet.service';

export const withdrawalSchema = z.object({
  amountSantim: z.number().int().positive(),
  method: z.enum(['bank_transfer', 'mobile_money']),
  bankName: z.string().trim().max(120).optional().nullable(),
  accountNumber: z.string().trim().max(60).optional().nullable(),
  accountHolder: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  methodId: z.string().uuid().optional().nullable(),
});

const methodSchema = withdrawalSchema.omit({ amountSantim: true, methodId: true }).extend({ isDefault: z.boolean().optional() });

/** /api/v1/wallet/* (design 5.10) — drivers and agents. */
@Controller('wallet/me')
@Roles('DRIVER', 'AGENT')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  async me(@CurrentUser() user: AuthUser) {
    return ok(await this.wallet.getWallet(user.id));
  }

  /** Old earnings summary (GET /drivers/me/earnings/summary). */
  @Get('summary')
  async summary(@CurrentUser() user: AuthUser) {
    return ok(await this.wallet.summary(user.id));
  }

  @Get('transactions')
  async transactions(@CurrentUser() user: AuthUser, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.wallet.transactions(user.id, page, { type: q.type });
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Post('withdrawals')
  @Idempotent()
  async withdraw(@CurrentUser() user: AuthUser, @Body(zod(withdrawalSchema)) body: z.infer<typeof withdrawalSchema>) {
    return ok(await this.wallet.requestWithdrawal(user.id, user.role, body), 'Withdrawal requested');
  }

  @Get('withdrawals')
  async withdrawals(@CurrentUser() user: AuthUser, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.wallet.listWithdrawals({ userId: user.id, status: q.status }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Post('methods')
  async addMethod(@CurrentUser() user: AuthUser, @Body(zod(methodSchema)) body: z.infer<typeof methodSchema>) {
    return ok(await this.wallet.addMethod(user.id, body), 'Payout method added');
  }
}
