import { generateKeyPairSync } from 'crypto';
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
process.env.JWT_PUBLIC_KEY = publicKey;
process.env.REDIS_ADAPTER_ENABLED = 'false';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io as connect, Socket } from 'socket.io-client';
import request from 'supertest';
import { signAccessToken, signServiceToken } from '@yc/auth-kit';
import { createEnvelope } from '@yc/events';
import { AppModule } from '../../src/app.module';
import { config } from '../../src/config';
import { KafkaBridge } from '../../src/events/kafka-bridge';
import { OrderDirectory } from '../../src/realtime/order-directory';

const token = (id: string, role: any, orgId: string | null = null) => signAccessToken({ userId: id, role, orgId, privateKey, issuer: config.JWT_ISSUER }).token;
const ORDER = '11111111-1111-4111-8111-111111111111';

describe('realtime gateway (socket integration)', () => {
  let app: INestApplication;
  let url: string;
  const sockets: Socket[] = [];

  const open = (tok?: string) =>
    new Promise<{ socket: Socket; hello: any }>((resolve, reject) => {
      const s = connect(url, { transports: ['websocket'], auth: tok ? { token: tok } : {}, reconnection: false, forceNew: true });
      sockets.push(s);
      s.on('connected', (hello) => resolve({ socket: s, hello }));
      s.on('connect_error', (err) => reject(err));
    });

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
    url = url.replace('[::1]', '127.0.0.1');
  });

  afterAll(async () => {
    sockets.forEach((s) => s.close());
    await app.close();
  });

  it('rejects a connection without a valid token', async () => {
    await expect(open()).rejects.toThrow(/token/i);
    await expect(open('nope')).rejects.toBeTruthy();
  });

  it('joins rooms from the token and receives internal emits', async () => {
    const { socket, hello } = await open(token('22222222-2222-4222-8222-222222222222', 'DRIVER'));
    expect(hello.type).toBe('connected');
    expect(hello.payload.rooms).toEqual(['user:22222222-2222-4222-8222-222222222222', 'driver:22222222-2222-4222-8222-222222222222']);
    const got = new Promise<any>((r) => socket.on('offer.new', r));
    const svc = signServiceToken('matching-service', 'realtime-gateway', config.INTERNAL_SERVICE_SECRET);
    await request(app.getHttpServer())
      .post('/internal/realtime/emit')
      .set('Authorization', `Bearer ${svc}`)
      .send({ rooms: ['driver:22222222-2222-4222-8222-222222222222'], event: 'offer.new', payload: { offerId: 'off-1', orderId: ORDER } })
      .expect(202);
    const msg = await got;
    expect(msg).toMatchObject({ type: 'offer.new', payload: { offerId: 'off-1' } });
    expect(typeof msg.eventId).toBe('string');
    expect(typeof msg.timestamp).toBe('string');
  });

  it('internal emit needs a service token', async () => {
    await request(app.getHttpServer()).post('/internal/realtime/emit').send({ rooms: ['dispatch'], event: 'x', payload: {} }).expect(403);
    const userTok = token('33333333-3333-4333-8333-333333333333', 'ADMIN');
    await request(app.getHttpServer()).post('/internal/realtime/emit').set('Authorization', `Bearer ${userTok}`).send({ rooms: ['dispatch'], event: 'x' }).expect(403);
  });

  it('lets the customer subscribe to their order and blocks others', async () => {
    const dir = app.get(OrderDirectory);
    dir.remember(ORDER, { customerId: '44444444-4444-4444-8444-444444444444', driverId: null });
    const owner = (await open(token('44444444-4444-4444-8444-444444444444', 'CUSTOMER'))).socket;
    const other = (await open(token('55555555-5555-4555-8555-555555555555', 'CUSTOMER'))).socket;
    await expect(owner.emitWithAck('subscribe.order', { orderId: ORDER })).resolves.toEqual({ ok: true, room: `order:${ORDER}` });
    await expect(other.emitWithAck('subscribe.order', { orderId: ORDER })).resolves.toEqual({ ok: false, error: 'FORBIDDEN' });
    await expect(owner.emitWithAck('subscribe.order', { orderId: 'bad' })).resolves.toEqual({ ok: false, error: 'INVALID_ORDER_ID' });

    // A trip event from Kafka reaches the subscribed customer only.
    const got = new Promise<any>((r) => owner.on('trip.status', r));
    let leaked = false;
    other.on('trip.status', () => (leaked = true));
    const sent = await app.get(KafkaBridge).handle(createEnvelope('trip.started', { tripId: 't1', orderId: ORDER, driverId: 'd1' }, { producer: 'trip-service', aggregateId: 't1', aggregateType: 'trip' }) as any);
    expect(sent).toBeGreaterThan(0);
    expect((await got).payload).toMatchObject({ tripId: 't1', status: 'DRIVER_EN_ROUTE' });
    await new Promise((r) => setTimeout(r, 100));
    expect(leaked).toBe(false);
  });

  it('dedupes offer.new pushed twice (direct emit + Kafka)', async () => {
    const driverId = '66666666-6666-4666-8666-666666666666';
    const { socket } = await open(token(driverId, 'DRIVER'));
    let count = 0;
    socket.on('offer.new', () => (count += 1));
    app.get(OrderDirectory).remember(ORDER, { customerId: '44444444-4444-4444-8444-444444444444', pickup: { lat: 9 }, dropoff: { lat: 8 } });
    const e = createEnvelope('matching.offer_created', { offerId: 'off-dup', orderId: ORDER, driverId, expiresAt: 'soon' }, { producer: 'matching-service', aggregateId: 'off-dup', aggregateType: 'offer' }) as any;
    await app.get(KafkaBridge).handle(e);
    await app.get(KafkaBridge).handle({ ...e, eventId: 'another-delivery' });
    await new Promise((r) => setTimeout(r, 150));
    expect(count).toBe(1);
  });

  it('serves health endpoints', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
  });
});
