import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Internal } from '@yc/auth-kit';
import { ok, zod } from '@yc/contracts';
import { z } from 'zod';
import { NotificationsService } from '../modules/notifications/notifications.service';

const sendSchema = z.object({
  templateKey: z.string().min(2).max(80),
  userId: z.string().uuid().nullable().optional(),
  to: z.object({ phone: z.string().nullable().optional(), email: z.string().email().nullable().optional() }).nullable().optional(),
  channels: z.array(z.enum(['in_app', 'push', 'sms', 'email'])).nullable().optional(),
  locale: z.string().max(5).nullable().optional(),
  data: z.record(z.unknown()).default({}),
});

/** POST /internal/notifications (design 5.11): request a send by template key, user and data. Queues and returns. */
@Controller('internal/notifications')
@Internal()
export class InternalController {
  constructor(private readonly svc: NotificationsService) {}

  @Post()
  @HttpCode(202)
  async send(@Body(zod(sendSchema)) body: z.infer<typeof sendSchema>) {
    const r = await this.svc.send(body as any);
    return ok(r, 'Queued');
  }
}
