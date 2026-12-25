import { randomUUID } from 'crypto';

type Row = Record<string, any>;

const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([k, v]) => {
    if (k === 'NOT') return !matches(row, v);
    if (k === 'OR') return (v as Row[]).some((w) => matches(row, w));
    if (k.includes('_') && v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && !('in' in v) && !('not' in v) && !('contains' in v) && !('gte' in v)) {
      return matches(row, v); // compound unique key e.g. orgId_userId
    }
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      if ('in' in v) return v.in.includes(row[k]);
      if ('not' in v) return row[k] !== v.not;
      if ('contains' in v) return String(row[k] ?? '').toLowerCase().includes(String(v.contains).toLowerCase());
      if ('gte' in v || 'lte' in v) return (!v.gte || row[k] >= v.gte) && (!v.lte || row[k] <= v.lte);
    }
    if (v instanceof Date) return row[k]?.getTime?.() === v.getTime();
    return row[k] === v;
  });

function table(rows: Row[], defaults: () => Row = () => ({})) {
  return {
    rows,
    findUnique: async ({ where }: any) => rows.find((r) => matches(r, where)) ?? null,
    findFirst: async ({ where, include }: any = {}) => {
      const r = rows.find((x) => matches(x, where ?? {}));
      return r ? (include?.org ? { ...r, org: (globalThis as any).__orgs.find((o: Row) => o.id === r.orgId) } : r) : null;
    },
    findMany: async ({ where }: any = {}) => rows.filter((r) => matches(r, where ?? {})),
    count: async ({ where }: any = {}) => rows.filter((r) => matches(r, where ?? {})).length,
    create: async ({ data }: any) => {
      const { members, settings, ...rest } = data;
      const r = { id: randomUUID(), createdAt: new Date(), ...defaults(), ...rest };
      rows.push(r);
      if (members?.create) (globalThis as any).__members.push({ id: randomUUID(), createdAt: new Date(), orgId: r.id, ...members.create });
      return r;
    },
    update: async ({ where, data }: any) => Object.assign(rows.find((r) => matches(r, where))!, data),
    updateMany: async ({ where, data }: any) => {
      const hit = rows.filter((r) => matches(r, where));
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    },
    upsert: async ({ where, create, update }: any) => {
      const r = rows.find((x) => matches(x, where));
      if (r) {
        for (const [k, v] of Object.entries(update)) r[k] = v && typeof v === 'object' && 'increment' in (v as any) ? (r[k] ?? 0) + (v as any).increment : v;
        return r;
      }
      const n = { id: randomUUID(), createdAt: new Date(), ...defaults(), ...create };
      rows.push(n);
      return n;
    },
    groupBy: async () => [],
  };
}

export function fakePrisma() {
  const orgs: Row[] = [];
  const members: Row[] = [];
  (globalThis as any).__orgs = orgs;
  (globalThis as any).__members = members;
  const db: any = {
    organization: table(orgs, () => ({ status: 'PENDING', orgType: 'FLEET' })),
    orgMember: table(members),
    orgInvite: table([], () => ({ status: 'PENDING' })),
    orgDriver: table([], () => ({ status: 'ACTIVE', online: false })),
    orgTruck: table([], () => ({ status: 'ACTIVE', kycStatus: 'PENDING' })),
    shipmentAssignment: table([], () => ({ status: 'REQUESTED' })),
    orgSetting: table([]),
    orgKpiDaily: table([], () => ({ assignedOrders: 0, deliveredTrips: 0, revenueSantim: 0 })),
    outboxEvent: table([]),
    $transaction: async (fn: any) => fn(db),
  };
  return db;
}
