import { randomUUID } from 'crypto';
import { Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import { Server, Socket } from 'socket.io';
import { AuthUser, extractBearer, verifyAccessToken } from '@yc/auth-kit';
import { RealtimeEvents, RealtimeMessage, Rooms } from '@yc/events';
import { HealthRegistry } from '@yc/observability';
import { config, jwtPublicKey, logger } from '../config';
import { Lru } from './lru';
import { OrderDirectory } from './order-directory';
import { autoRooms, canSubscribeOrder, isValidRoom } from './rooms';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function wrap<P>(type: string, payload: P, eventId: string = randomUUID()): RealtimeMessage<P> {
  return { eventId, type, timestamp: new Date().toISOString(), payload };
}

/** Socket.IO server attached to the Nest HTTP server (design 5.2). */
@Injectable()
export class SocketServer implements OnApplicationBootstrap, OnModuleDestroy {
  io?: Server;
  private pub?: Redis;
  private sub?: Redis;
  /** offer ids already pushed (matching may push directly and via Kafka). */
  private readonly pushed = new Lru<string, true>(50_000);
  private readonly publicKey = jwtPublicKey();

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly orders: OrderDirectory,
    private readonly health: HealthRegistry,
  ) {}

  onApplicationBootstrap(): void {
    const httpServer = this.adapterHost.httpAdapter.getHttpServer();
    const origins = config.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
    this.io = new Server(httpServer, {
      cors: { origin: origins.includes('*') ? true : origins, methods: ['GET', 'POST'] },
      transports: ['websocket', 'polling'],
      pingInterval: 25_000,
      pingTimeout: 20_000,
    });

    if (config.REDIS_ADAPTER_ENABLED && config.NODE_ENV !== 'test') {
      this.pub = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
      this.sub = this.pub.duplicate();
      this.pub.on('error', () => undefined);
      this.sub.on('error', () => undefined);
      this.io.adapter(createAdapter(this.pub, this.sub));
      this.health.register('redis', async () => {
        if (this.pub?.status !== 'ready') throw new Error('redis not ready');
      });
    }

    this.io.use((socket, next) => {
      try {
        socket.data.user = this.authenticate(socket);
        next();
      } catch (err: any) {
        next(Object.assign(new Error(err?.message ?? 'unauthorized'), { data: { code: 'UNAUTHORIZED' } }));
      }
    });

    this.io.on('connection', (socket) => this.onConnection(socket));
    logger.info('Socket.IO attached');
  }

  async onModuleDestroy(): Promise<void> {
    await new Promise<void>((resolve) => (this.io ? this.io.close(() => resolve()) : resolve()));
    this.pub?.disconnect();
    this.sub?.disconnect();
  }

  /** Token from the handshake `auth.token` or the Authorization header. */
  authenticate(socket: Pick<Socket, 'handshake'>): AuthUser {
    const raw = (socket.handshake.auth as any)?.token ?? extractBearer(socket.handshake.headers?.authorization as string | undefined);
    const token = typeof raw === 'string' ? raw.replace(/^Bearer\s+/i, '') : null;
    if (!token) throw new Error('Access token required');
    if (!this.publicKey) throw new Error('JWT public key not configured');
    return verifyAccessToken(token, this.publicKey, config.JWT_ISSUER);
  }

  private onConnection(socket: Socket): void {
    const user = socket.data.user as AuthUser;
    const rooms = autoRooms(user);
    void socket.join(rooms);
    socket.emit('connected', wrap('connected', { userId: user.id, role: user.role, rooms }));

    socket.on(RealtimeEvents.SUBSCRIBE_ORDER, async (body: any, ack?: (r: unknown) => void) => {
      const orderId = typeof body === 'string' ? body : body?.orderId;
      const reply = (r: unknown) => (typeof ack === 'function' ? ack(r) : socket.emit('subscribe.order.result', r));
      if (typeof orderId !== 'string' || !UUID.test(orderId)) return reply({ ok: false, error: 'INVALID_ORDER_ID' });
      const info = user.role === 'ADMIN' || user.role === 'SUPER_ADMIN' ? null : await this.orders.lookup(orderId);
      if (!canSubscribeOrder(user, info)) return reply({ ok: false, error: 'FORBIDDEN' });
      await socket.join(Rooms.order(orderId));
      return reply({ ok: true, room: Rooms.order(orderId) });
    });

    socket.on(RealtimeEvents.UNSUBSCRIBE_ORDER, async (body: any, ack?: (r: unknown) => void) => {
      const orderId = typeof body === 'string' ? body : body?.orderId;
      if (typeof orderId === 'string') await socket.leave(Rooms.order(orderId));
      if (typeof ack === 'function') ack({ ok: true });
    });
  }

  /**
   * Sends one message to rooms. Returns false when skipped as a duplicate.
   * `offer.new` is de-duplicated by offerId (Matching may push directly and via Kafka).
   */
  emit(rooms: string[], event: string, payload: unknown, opts: { messageId?: string; dedupeKey?: string } = {}): boolean {
    if (!this.io) return false;
    const key = opts.dedupeKey ?? (event === RealtimeEvents.OFFER_NEW && (payload as any)?.offerId ? `offer:${(payload as any).offerId}` : undefined);
    if (key) {
      if (this.pushed.has(key)) return false;
      this.pushed.set(key, true);
    }
    const valid = rooms.filter(isValidRoom);
    if (!valid.length) return false;
    this.io.to(valid).emit(event, wrap(event, payload, opts.messageId));
    return true;
  }
}
