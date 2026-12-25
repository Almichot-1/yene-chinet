import { createEnvelope } from '@yc/events';
import { EventConsumer, KafkaBus, Outbox, memoryProcessedStore } from '@yc/kafka-kit';
import { createLogger } from '@yc/observability';
import { CustomersService } from '../../src/modules/customers/customers.service';
import { fakePrisma } from './fake-prisma';

const logger = createLogger({ service: 'test', level: 'silent' });
const identity = { getAccount: async () => ({ id: 'x', fullName: 'Abebe', phone: '+251911223344', email: null, role: 'CUSTOMER', status: 'ACTIVE', locale: 'am' }), listAccounts: async () => [] };
const storage = { presignDownload: async () => 'https://signed', delete: async () => undefined, verifyUploaded: async () => ({}), presignUpload: async () => ({}) };
const make = () => { const db = fakePrisma(); return { db, svc: new CustomersService(db, new Outbox('customer-service'), identity as any, storage as any) }; };
const USER = '11111111-1111-4111-8111-111111111111';

describe('customer profile from identity.user.registered', () => {
  it('creates the profile once even when the event is delivered twice', async () => {
    const { db, svc } = make();
    const bus = new KafkaBus({ clientId: 't', brokers: [], enabled: false, logger });
    const consumer = new EventConsumer({
      bus, groupId: 'customer-service', topics: [], processed: memoryProcessedStore(), logger,
      handlers: { 'identity.user.registered': async (e) => { await svc.createProfile({ userId: e.payload.userId, fullName: e.payload.fullName ?? 'C', locale: e.payload.locale }); } },
    });
    const env = createEnvelope('identity.user.registered', { userId: USER, role: 'CUSTOMER', phone: '09******44', fullName: 'Abebe', locale: 'am' }, { producer: 'identity-service', aggregateId: USER, aggregateType: 'account' });
    expect(await consumer.handle(env)).toBe('processed');
    expect(await consumer.handle(env)).toBe('duplicate');
    expect(db.customers).toHaveLength(1);
    expect(db.customers[0].preferredLanguage).toBe('am');
  });

  it('createProfile itself is idempotent (redelivery after a lost processed mark)', async () => {
    const { db, svc } = make();
    const a = await svc.createProfile({ userId: USER, fullName: 'A' });
    const b = await svc.createProfile({ userId: USER, fullName: 'B' });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(db.customers).toHaveLength(1);
  });

  it('keeps company name and TIN for old company accounts', async () => {
    const { svc } = make();
    const { customer } = await svc.createProfile({ userId: USER, fullName: 'Ltd', companyName: 'Abay PLC', tinNumber: '0012' });
    expect(customer.companyName).toBe('Abay PLC');
  });
});

describe('PATCH /customers/me', () => {
  it('accepts the old nested shape and publishes customer.profile_updated', async () => {
    const { db, svc } = make();
    const view = await svc.updateMe(USER, {
      profile: { email: 'a@b.et', preferredLanguage: 'om' },
      address: { addressLine1: 'Bole', latitude: 9.0, longitude: 38.7 },
      notificationsEnabled: false,
    } as any);
    expect(view.email).toBe('a@b.et');
    expect(view.preferredLanguage).toBe('om');
    expect(view.notificationsEnabled).toBe(false);
    expect(view.address?.addressLine1).toBe('Bole');
    const evt = db.outbox.find((o: any) => o.eventType === 'customer.profile_updated');
    expect(evt.payload.payload.changedFields).toEqual(expect.arrayContaining(['email', 'preferredLanguage', 'address', 'notificationsEnabled']));
  });

  it('rejects an incomplete new default address', async () => {
    const { svc } = make();
    await expect(svc.updateMe(USER, { defaultAddress: { addressLine1: 'x' } } as any)).rejects.toMatchObject({ status: 400 });
  });

  it('refuses a photo key that belongs to someone else', async () => {
    const { svc } = make();
    await expect(svc.setPhoto(USER, 'profile/someone-else/a.jpg')).rejects.toMatchObject({ status: 403 });
  });
});

describe('saved addresses', () => {
  it('first address becomes default; another user cannot delete it', async () => {
    const { svc } = make();
    const a = await svc.addAddress(USER, { addressLine1: 'Piassa', latitude: 9.03, longitude: 38.75, country: 'Ethiopia' } as any);
    expect(a.isDefault).toBe(true);
    await expect(svc.removeAddress('22222222-2222-4222-8222-222222222222', a.id)).rejects.toMatchObject({ status: 404 });
    await svc.removeAddress(USER, a.id);
    expect(await svc.listAddresses(USER)).toHaveLength(0);
  });

  it('toggles preferred drivers', async () => {
    const { svc } = make();
    const d = '33333333-3333-4333-8333-333333333333';
    expect(await svc.setPreferredDriver(USER, d, true)).toEqual([d]);
    expect(await svc.setPreferredDriver(USER, d, false)).toEqual([]);
  });
});
