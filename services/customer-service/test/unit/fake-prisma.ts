import { randomUUID } from 'crypto';

/** Minimal in-memory Prisma double for the customer-service unit tests. */
export function fakePrisma() {
  const customers: any[] = [];
  const addresses: any[] = [];
  const contacts: any[] = [];
  const prefs: any[] = [];
  const outbox: any[] = [];
  const full = (c: any) =>
    c && {
      ...c,
      addresses: addresses.filter((a) => a.customerId === c.id),
      defaultAddress: addresses.find((a) => a.id === c.defaultAddressId) ?? null,
      contacts: contacts.filter((x) => x.customerId === c.id),
      preference: prefs.find((p) => p.customerId === c.id) ?? null,
    };
  const findCustomer = (where: any) =>
    customers.find((c) => (where.userId ? c.userId === where.userId : where.id ? c.id === where.id : where.OR ? where.OR.some((o: any) => (o.id && c.id === o.id) || (o.userId && c.userId === o.userId)) : false));
  const db: any = {
    customers, addresses, outbox, prefs,
    customer: {
      findUnique: async ({ where, include }: any) => { const c = findCustomer(where); return include ? full(c) ?? null : c ?? null; },
      findFirst: async ({ where, include }: any) => { const c = findCustomer(where); return include ? full(c) ?? null : c ?? null; },
      create: async ({ data }: any) => {
        if (customers.some((c) => c.userId === data.userId)) { const e: any = new Error('dup'); e.code = 'P2002'; throw e; }
        const { preference, ...rest } = data;
        const c = { id: randomUUID(), email: null, companyName: null, tinNumber: null, photoKey: null, defaultAddressId: null, preferredLanguage: 'en', createdAt: new Date(), updatedAt: new Date(), ...rest };
        customers.push(c);
        if (preference) prefs.push({ customerId: c.id, notificationsEnabled: true, preferredDriverIds: [] });
        return c;
      },
      update: async ({ where, data }: any) => Object.assign(customers.find((c) => c.id === where.id), data, { updatedAt: new Date() }),
    },
    address: {
      create: async ({ data }: any) => { const a = { id: randomUUID(), createdAt: new Date(), label: null, addressLine2: null, city: null, region: null, postalCode: null, ...data }; addresses.push(a); return a; },
      update: async ({ where, data }: any) => Object.assign(addresses.find((a) => a.id === where.id), data),
      delete: async ({ where }: any) => { const i = addresses.findIndex((a) => a.id === where.id); addresses.splice(i, 1); },
    },
    preference: {
      upsert: async ({ where, create, update }: any) => { const p = prefs.find((x) => x.customerId === where.customerId); if (p) return Object.assign(p, update); prefs.push({ notificationsEnabled: true, preferredDriverIds: [], ...create }); return create; },
    },
    contact: { create: async ({ data }: any) => { const c = { id: randomUUID(), ...data }; contacts.push(c); return c; }, deleteMany: async () => ({ count: 0 }) },
    outboxEvent: { create: async ({ data }: any) => { outbox.push(data); return data; } },
    $transaction: async (fn: any) => fn(db),
  };
  return db;
}
