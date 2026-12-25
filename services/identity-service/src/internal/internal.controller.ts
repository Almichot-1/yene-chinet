import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Internal } from '@yc/auth-kit';
import { ALL_ROLES, ApiError, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { decryptPii } from '../common/pii';
import { AccountsService } from '../modules/users/accounts.service';
import { Notifier } from '../modules/auth/notifier';
import { PrismaService } from '../infra/prisma.service';

const createSchema = z.object({
  fullName: z.string().trim().min(2),
  phone: z.string().min(9),
  role: z.enum(ALL_ROLES as [string, ...string[]]),
  email: z.string().email().optional().nullable(),
  password: z.string().optional().nullable(),
  /** Accounts made by an agent or admin are active and get an SMS start link (design 5.5 agent rules). */
  sendStartLink: z.boolean().default(true),
  createdBy: z.string().uuid().optional(),
});

/** Service-token-only routes (design 5.3 + 8.2: /internal/* is never exposed at the gateway). */
@Controller('internal/users')
@Internal()
export class InternalController {
  constructor(
    private readonly accounts: AccountsService,
    private readonly prisma: PrismaService,
    private readonly notifier: Notifier,
  ) {}

  /** For the gateway, which caches the answer in Redis for 60 s (design 5.3). */
  @Get(':id/validate')
  async validate(@Param('id', new ParseUUIDPipe()) id: string) {
    const a = await this.prisma.account.findUnique({ where: { id }, select: { id: true, role: true, status: true, orgId: true, deletedAt: true } });
    if (!a) return ok({ id, active: false, status: 'NOT_FOUND' });
    return ok({ id: a.id, role: a.role, orgId: a.orgId, status: a.status, active: a.status === 'ACTIVE' && !a.deletedAt });
  }

  @Get('lookup')
  async lookup(@Query('phone') phone?: string, @Query('email') email?: string) {
    if (!phone && !email) throw ApiError.badRequest('phone or email is required');
    const a = phone ? await this.accounts.findByPhone(phone) : await this.accounts.findByEmail(email!);
    return ok(a ? this.accounts.toView(a) : null);
  }

  /** Contact details for Notification (phone is decrypted only here). */
  @Get(':id/contact')
  async contact(@Param('id', new ParseUUIDPipe()) id: string) {
    const a = await this.accounts.getById(id);
    return ok({ id: a.id, fullName: a.fullName, phone: decryptPii(a.phoneEnc), email: a.email, locale: a.locale, role: a.role });
  }

  @Get(':id')
  async byId(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(this.accounts.toView(await this.accounts.getById(id)));
  }

  /** Search across roles for the Admin service (GET /admin/users lives there). */
  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const ids = q.ids ? q.ids.split(',').filter(Boolean) : undefined;
    const { items, total } = await this.accounts.list({ search: q.search ?? q.q, role: q.role, status: q.status, ids }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Used by Supply (agent creates a driver account; admin creates an agent account). */
  @Post()
  async create(@Body(zod(createSchema)) body: z.infer<typeof createSchema>) {
    const existing = await this.accounts.findByPhone(body.phone);
    if (existing) return ok({ user: this.accounts.toView(existing), created: false });
    const account = await this.accounts.create({
      fullName: body.fullName,
      phone: body.phone,
      email: body.email,
      role: body.role as any,
      password: body.password ?? null,
      status: 'ACTIVE',
      grantedBy: body.createdBy ?? null,
    });
    const view = this.accounts.toView(account);
    if (body.sendStartLink) await this.notifier.sendStartLink(view.phone, { userId: view.id, fullName: view.fullName, role: view.role });
    return ok({ user: view, created: true });
  }

  /** Fleet sets the org of a fleet owner so the access token can carry orgId (design 9.1). */
  @Patch(':id/org')
  async setOrg(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(z.object({ orgId: z.string().uuid().nullable() }))) body: { orgId: string | null }) {
    await this.accounts.getById(id);
    await this.prisma.account.update({ where: { id }, data: { orgId: body.orgId } });
    return ok({ id, orgId: body.orgId });
  }
}
