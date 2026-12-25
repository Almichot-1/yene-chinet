import { createHmac } from 'crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { signAccessToken, signServiceToken } from '@yc/auth-kit';
import { FakeChapa, CUSTOMER, DRIVER, ORDER, peers } from '../helpers/fixtures';
import { FakePrisma } from '../helpers/fake-prisma';

// Key pair comes from test/unit/setup-env.ts (loaded before config.ts).
const privateKey = process.env.TEST_JWT_PRIVATE_KEY as string;

/* eslint-disable @typescript-eslint/no-var-requires */
const { AppModule } = require('../../src/app.module');
const { PrismaService } = require('../../src/infra/prisma.service');
const { PeerClients } = require('../../src/infra/clients');
const { CHAPA_GATEWAY } = require('../../src/modules/payments/payments.service');

const token = (userId: string, role: string) => signAccessToken({ userId, role: role as any, privateKey, issuer: 'yene-chinet-identity' }).token;
const ADMIN = '77777777-7777-4777-8777-777777777777';

describe('payment-service HTTP', () => {
  let app: INestApplication;
  let prisma: FakePrisma;
  let chapa: FakeChapa;

  beforeAll(async () => {
    prisma = new FakePrisma();
    chapa = new FakeChapa();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(PeerClients)
      .useValue(peers())
      .overrideProvider(CHAPA_GATEWAY)
      .useValue(chapa)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true, logger: false });
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('health is public', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200);
  });

  it('requires a token and answers in the design error format', async () => {
    const res = await request(app.getHttpServer()).post('/payments/checkout').send({ orderId: ORDER }).expect(401);
    expect(res.body).toEqual({ error: expect.objectContaining({ code: 'UNAUTHORIZED', message: expect.any(String) }) });
  });

  it('checks roles: a driver cannot start a checkout', async () => {
    await request(app.getHttpServer())
      .post('/payments/checkout')
      .set('Authorization', `Bearer ${token(DRIVER, 'DRIVER')}`)
      .set('Idempotency-Key', 'x')
      .send({ orderId: ORDER })
      .expect(403);
  });

  it('requires Idempotency-Key on checkout', async () => {
    const res = await request(app.getHttpServer())
      .post('/payments/checkout')
      .set('Authorization', `Bearer ${token(CUSTOMER, 'CUSTOMER')}`)
      .send({ orderId: ORDER })
      .expect(400);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('same Idempotency-Key returns the first response; one payment, one Chapa call', async () => {
    const send = () =>
      request(app.getHttpServer())
        .post('/payments/checkout')
        .set('Authorization', `Bearer ${token(CUSTOMER, 'CUSTOMER')}`)
        .set('Idempotency-Key', 'checkout-key-1')
        .send({ orderId: ORDER });
    const first = await send().expect(201);
    await new Promise((r) => setTimeout(r, 20));
    const second = await send().expect(201);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body).toEqual(first.body);
    expect(prisma.tables.payment).toHaveLength(1);
    expect(chapa.calls.init).toBe(1);
    expect(first.body.data).toMatchObject({ orderId: ORDER, amountSantim: 115000, currency: 'ETB' });
  });

  it('rejects a forged webhook (raw body signature) and accepts a signed one', async () => {
    const txRef = prisma.tables.paymentAttempt[0].txRef;
    const body = JSON.stringify({ tx_ref: txRef, status: 'success' });
    const forged = await request(app.getHttpServer())
      .post('/payments/webhooks/chapa')
      .set('Content-Type', 'application/json')
      .set('x-chapa-signature', createHmac('sha256', 'attacker').update(body).digest('hex'))
      .send(body)
      .expect(401);
    expect(forged.body.error.code).toBe('INVALID_SIGNATURE');

    chapa.verifyResult = () => ({ status: 'success', amount: '1150.00', currency: 'ETB', raw: {} });
    const ok = await request(app.getHttpServer())
      .post('/payments/webhooks/chapa')
      .set('Content-Type', 'application/json')
      .set('x-chapa-signature', createHmac('sha256', 'test-webhook-secret').update(body).digest('hex'))
      .send(body)
      .expect(200);
    expect(ok.body.data.outcome).toBe('SUCCEEDED');
    expect(prisma.tables.payment[0].status).toBe('SUCCEEDED');
  });

  it('owner can read the payment; another customer cannot', async () => {
    const id = prisma.tables.payment[0].id;
    await request(app.getHttpServer()).get(`/payments/${id}`).set('Authorization', `Bearer ${token(CUSTOMER, 'CUSTOMER')}`).expect(200);
    await request(app.getHttpServer())
      .get(`/payments/${id}`)
      .set('Authorization', `Bearer ${token('88888888-8888-4888-8888-888888888888', 'CUSTOMER')}`)
      .expect(403);
  });

  it('the public redirect page confirms the payment', async () => {
    const txRef = prisma.tables.paymentAttempt[0].txRef;
    const res = await request(app.getHttpServer()).get(`/payments/callback?tx_ref=${txRef}`).expect(200);
    expect(res.text).toContain('data-status="SUCCEEDED"');
  });

  it('internal routes need a service token', async () => {
    await request(app.getHttpServer()).get(`/internal/payments/by-order/${ORDER}`).set('Authorization', `Bearer ${token(ADMIN, 'ADMIN')}`).expect(403);
    const res = await request(app.getHttpServer())
      .get(`/internal/payments/by-order/${ORDER}`)
      .set('Authorization', `Bearer ${signServiceToken('order-service', 'payment-service', 'dev-only-internal-service-secret-change-me')}`)
      .expect(200);
    expect(res.body.data.status).toBe('SUCCEEDED');
  });

  it('admin refund through the API is idempotent; ledger adjustment is Super Admin only', async () => {
    const id = prisma.tables.payment[0].id;
    const refund = () =>
      request(app.getHttpServer())
        .post(`/payments/${id}/refund`)
        .set('Authorization', `Bearer ${token(ADMIN, 'ADMIN')}`)
        .set('Idempotency-Key', 'refund-1')
        .send({ amountSantim: 15000, reason: 'Goodwill' });
    const r1 = await refund().expect(201);
    const r2 = await refund().expect(201);
    expect(r2.body).toEqual(r1.body);
    expect(prisma.tables.refund).toHaveLength(1);
    expect(prisma.tables.payment[0]).toMatchObject({ status: 'PARTIALLY_REFUNDED', refundedSantim: 15000 });

    await request(app.getHttpServer())
      .post('/admin/ledger/adjustment')
      .set('Authorization', `Bearer ${token(ADMIN, 'ADMIN')}`)
      .set('Idempotency-Key', 'adj-1')
      .send({ userId: DRIVER, amountSantim: 100, type: 'credit', reason: 'Bonus' })
      .expect(403);
    await request(app.getHttpServer())
      .post('/admin/ledger/adjustment')
      .set('Authorization', `Bearer ${token(ADMIN, 'SUPER_ADMIN')}`)
      .set('Idempotency-Key', 'adj-1')
      .send({ userId: DRIVER, amountSantim: 100, type: 'credit', reason: 'Bonus' })
      .expect(201);
    const tb = await request(app.getHttpServer()).get('/admin/ledger/trial-balance').set('Authorization', `Bearer ${token(ADMIN, 'ADMIN')}`).expect(200);
    expect(tb.body.data.balanced).toBe(true);
  });

  it('driver wallet endpoints', async () => {
    const res = await request(app.getHttpServer()).get('/wallet/me').set('Authorization', `Bearer ${token(DRIVER, 'DRIVER')}`).expect(200);
    expect(res.body.data).toMatchObject({ userId: DRIVER, balanceSantim: 100, currency: 'ETB' });
    await request(app.getHttpServer()).get('/wallet/me').set('Authorization', `Bearer ${token(CUSTOMER, 'CUSTOMER')}`).expect(403);
    const tx = await request(app.getHttpServer()).get('/wallet/me/transactions?page=1&limit=5').set('Authorization', `Bearer ${token(DRIVER, 'DRIVER')}`).expect(200);
    expect(tx.body.meta).toEqual({ page: 1, limit: 5, total: 1 });
    await request(app.getHttpServer())
      .post('/wallet/me/withdrawals')
      .set('Authorization', `Bearer ${token(DRIVER, 'DRIVER')}`)
      .set('Idempotency-Key', 'wd-1')
      .send({ amountSantim: 100.5, method: 'mobile_money', phone: '0911' })
      .expect(400);
  });
});
