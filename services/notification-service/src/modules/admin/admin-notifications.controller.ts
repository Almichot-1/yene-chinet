import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ApiError, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { NotificationsService } from '../notifications/notifications.service';
import { TemplatesService } from '../templates/templates.service';

const channel = z.enum(['in_app', 'push', 'sms', 'email']);
const templateSchema = z.object({
  language: z.enum(['en', 'am', 'om', 'ti']).default('en'),
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(2000),
  channels: z.array(channel).min(1).optional(),
  category: z.enum(['OTP', 'MONEY', 'GENERAL']).optional(),
  description: z.string().max(300).optional(),
});
const broadcastSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(2000),
  role: z.string().optional(),
  city: z.string().optional(),
  orgId: z.string().uuid().optional(),
  userIds: z.array(z.string().uuid()).max(5000).optional(),
  channels: z.array(channel).min(1).optional(),
});
/** Old admin send: { title, body, role?: 'driver'|'customer', targetUserId? }. */
const sendSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(2000),
  role: z.string().optional(),
  targetUserId: z.string().uuid().optional(),
});

@Controller('admin/notifications')
@Roles('ADMIN')
export class AdminNotificationsController {
  constructor(
    private readonly svc: NotificationsService,
    private readonly templates: TemplatesService,
  ) {}

  @Get('templates')
  async list() {
    return ok(await this.templates.list());
  }

  @Put('templates/:key')
  async edit(@Param('key') key: string, @Body(zod(templateSchema)) body: z.infer<typeof templateSchema>, @CurrentUser() user: AuthUser) {
    if (!/^[a-z0-9_.]{2,80}$/.test(key)) throw ApiError.badRequest('Invalid template key');
    return ok(await this.templates.edit(key, body, user.id), 'Template saved');
  }

  @Post('broadcast')
  @HttpCode(202)
  async broadcast(@Body(zod(broadcastSchema)) body: z.infer<typeof broadcastSchema>) {
    return ok(await this.svc.broadcast(body), 'Broadcast queued');
  }

  @Post('send')
  @HttpCode(202)
  async send(@Body(zod(sendSchema)) body: z.infer<typeof sendSchema>) {
    if (body.targetUserId) {
      const r = await this.svc.send({ templateKey: 'admin_message', userId: body.targetUserId, data: { title: body.title, body: body.body } });
      return ok({ queued: r.messageId ? 1 : 0, messageId: r.messageId }, 'Notification queued');
    }
    if (!body.role) throw ApiError.badRequest('role or targetUserId is required');
    return ok(await this.svc.broadcast({ title: body.title, body: body.body, role: body.role }), 'Broadcast queued');
  }

  @Get('log')
  async log(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.svc.log({ status: q.status, channel: q.channel, userId: q.userId, templateKey: q.templateKey }, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }
}
