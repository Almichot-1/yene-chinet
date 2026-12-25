import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Internal } from '@yc/auth-kit';
import { ok, zod } from '@yc/contracts';
import { z } from 'zod';
import { isValidRoom } from '../realtime/rooms';
import { SocketServer } from '../realtime/socket.server';

export const emitSchema = z.object({
  rooms: z.array(z.string().refine(isValidRoom, 'invalid room')).min(1).max(50),
  event: z.string().min(1).max(64),
  payload: z.unknown().default({}),
});

/** POST /internal/realtime/emit — other services push socket messages (RealtimeEmitRequest). */
@Controller('internal/realtime')
@Internal()
export class EmitController {
  constructor(private readonly sockets: SocketServer) {}

  @Post('emit')
  @HttpCode(202)
  emit(@Body(zod(emitSchema)) body: z.infer<typeof emitSchema>) {
    const delivered = this.sockets.emit(body.rooms, body.event, body.payload);
    return ok({ accepted: true, delivered });
  }
}
