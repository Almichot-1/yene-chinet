import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser } from '@yc/auth-kit';
import { ok, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { NotificationsService } from './notifications.service';

const deviceSchema = z.object({ token: z.string().min(10).max(4096), deviceType: z.string().trim().max(30).default('mobile') });
const unregisterSchema = z.object({ token: z.string().min(10).max(4096) });
const deleteSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(200) });
const prefsSchema = z.object({
  notificationsEnabled: z.boolean().optional(),
  language: z.enum(['en', 'am', 'om', 'ti']).nullable().optional(),
  pushEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
});

/** /api/v1/notifications/* for any logged-in user (design 5.11 + old inbox features). */
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly svc: NotificationsService) {}

  @Post('devices')
  @HttpCode(200)
  async register(@CurrentUser() user: AuthUser, @Body(zod(deviceSchema)) body: z.infer<typeof deviceSchema>) {
    return ok(await this.svc.registerDevice(user.id, body.token, body.deviceType), 'Device registered');
  }

  /** Old POST /notifications/fcm-token/unregister kept as a body variant. */
  @Post('devices/unregister')
  @HttpCode(200)
  async unregisterBody(@CurrentUser() user: AuthUser, @Body(zod(unregisterSchema)) body: z.infer<typeof unregisterSchema>) {
    await this.svc.unregisterDevice(user.id, body.token);
    return ok(null, 'Device removed');
  }

  @Delete('devices/:token')
  async unregister(@CurrentUser() user: AuthUser, @Param('token') token: string) {
    await this.svc.unregisterDevice(user.id, token);
    return ok(null, 'Device removed');
  }

  @Get('me')
  async inbox(@CurrentUser() user: AuthUser, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total, unreadCount } = await this.svc.inbox(user.id, page, q.unread === 'true');
    return { success: true, data: items, meta: { page: page.page, limit: page.limit, total, unreadCount } };
  }

  @Get('me/unread-count')
  async unread(@CurrentUser() user: AuthUser) {
    return ok({ count: await this.svc.unreadCount(user.id) });
  }

  @Post('me/read-all')
  @HttpCode(200)
  async readAll(@CurrentUser() user: AuthUser) {
    return ok({ updated: await this.svc.markAllRead(user.id) }, 'All notifications marked as read');
  }

  @Post('me/delete')
  @HttpCode(200)
  async deleteMany(@CurrentUser() user: AuthUser, @Body(zod(deleteSchema)) body: z.infer<typeof deleteSchema>) {
    return ok({ deleted: await this.svc.remove(user.id, body.ids) });
  }

  @Get('me/preferences')
  async prefs(@CurrentUser() user: AuthUser) {
    return ok(await this.svc.preferences(user.id));
  }

  @Patch('me/preferences')
  async updatePrefs(@CurrentUser() user: AuthUser, @Body(zod(prefsSchema)) body: z.infer<typeof prefsSchema>) {
    return ok(await this.svc.updatePreferences(user.id, body), 'Preferences updated');
  }

  @Post('me/:id/read')
  @HttpCode(200)
  async read(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.svc.markRead(user.id, id));
  }

  @Delete('me/:id')
  async remove(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    await this.svc.remove(user.id, [id]);
    return ok(null, 'Notification deleted');
  }
}
