import { randomUUID } from 'crypto';

/**
 * Tiny in-memory Prisma stand-in for unit tests. Supports the operators the
 * service uses: equality, null, in, not, lt/lte/gt/gte, OR, increment,
 * include of has-many relations declared in RELATIONS.
 */
type Row = Record<string, any>;

const RELATIONS: Record<string, Record<string, { model: string; fk: string; many: boolean; local?: string }>> = {
  kycCase: {
    documents: { model: 'kycDocument', fk: 'caseId', many: true },
    decisions: { model: 'kycDecision', fk: 'caseId', many: true },
    reviews: { model: 'kycReview', fk: 'caseId', many: true },
  },
  driver: {
    documents: { model: 'driverDocument', fk: 'driverId', many: true },
    activeVehicle: { model: 'vehicle', fk: 'id', many: false, local: 'activeVehicleId' },
    presence: { model: 'driverPresence', fk: 'driverId', many: false, local: 'id' },
  },
  vehicle: { documents: { model: 'driverDocument', fk: 'vehicleId', many: true } },
  onboardingTask: { visits: { model: 'fieldVisit', fk: 'taskId', many: true } },
};

const DEFAULTS: Record<string, Row> = {
  driver: { approvalStatus: 'PENDING', kycStatus: 'NOT_SUBMITTED', online: false, activeDispute: false, isEligibleForMatching: false, ratingAvg: 0, ratingCount: 0, acceptedJobs: 0, totalOfferedJobs: 0, completedTrips: 0, cancelledTrips: 0, penaltyBalanceSantim: 0, city: 'addis-ababa', activeTripId: null, activeOrderId: null, activeVehicleId: null, orgId: null, agentId: null, insuranceExpiry: null, lastTripEndedAt: null, languages: [] },
  vehicle: { status: 'ACTIVE', verificationStatus: 'PENDING', insuranceExpiry: null, vehicleCategoryCode: null, capacityM3: null, ownerDriverId: null, orgId: null },
  driverDocument: { status: 'PENDING', side: 'SINGLE', vehicleId: null, expiresAt: null, rejectionReason: null },
  kycCase: { status: 'SUBMITTED', vehicleId: null, agentId: null, taskId: null, resubmissionOf: null, notes: null },
  onboardingTask: { status: 'ASSIGNED', fileIds: [], driverId: null },
  commission: { status: 'CREATED', currency: 'ETB' },
  agent: { status: 'PENDING', online: false },
};

function matchValue(value: any, cond: any): boolean {
  if (cond === null) return value === null || value === undefined;
  if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
  if (typeof cond === 'object' && !Array.isArray(cond)) {
    if ('in' in cond && !cond.in.includes(value)) return false;
    if ('not' in cond) {
      if (cond.not === null ? value === null || value === undefined : value === cond.not) return false;
    }
    if ('lt' in cond && !(value != null && value < cond.lt)) return false;
    if ('lte' in cond && !(value != null && value <= cond.lte)) return false;
    if ('gt' in cond && !(value != null && value > cond.gt)) return false;
    if ('gte' in cond && !(value != null && value >= cond.gte)) return false;
    if ('contains' in cond && !(typeof value === 'string' && value.toLowerCase().includes(String(cond.contains).toLowerCase()))) return false;
    return true;
  }
  return value === cond;
}

export function matches(row: Row, where: any = {}): boolean {
  for (const [k, cond] of Object.entries(where ?? {})) {
    if (k === 'OR') {
      if (!(cond as any[]).some((w) => matches(row, w))) return false;
      continue;
    }
    if (k === 'AND') {
      if (!(cond as any[]).every((w) => matches(row, w))) return false;
      continue;
    }
    if (cond === undefined) continue;
    // compound unique keys like key_scope / eventId_consumer
    if (k.includes('_') && typeof cond === 'object' && cond && !('in' in cond) && Object.keys(cond).every((f) => f in row || true) && !(k in row)) {
      if (!matches(row, cond)) return false;
      continue;
    }
    if (!matchValue(row[k], cond)) return false;
  }
  return true;
}

function applyData(row: Row, data: Row) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && 'increment' in v) row[k] = (row[k] ?? 0) + v.increment;
    else if (v !== undefined) row[k] = v;
  }
  row.updatedAt = new Date();
}

export function createFakePrisma() {
  const tables: Record<string, Row[]> = {};
  const table = (m: string) => (tables[m] ??= []);
  const withIncludes = (m: string, row: Row | undefined, include?: any): any => {
    if (!row) return null;
    const out = { ...row };
    if (include) {
      for (const [rel, spec] of Object.entries(include)) {
        const r = RELATIONS[m]?.[rel];
        if (!r || !spec) continue;
        if (r.many) out[rel] = table(r.model).filter((x) => x[r.fk] === row.id).map((x) => ({ ...x }));
        else out[rel] = table(r.model).find((x) => x[r.fk] === row[r.local ?? 'id']) ?? null;
      }
    }
    return out;
  };
  const delegate = (m: string) => ({
    findUnique: async ({ where, include }: any) => withIncludes(m, table(m).find((r) => matches(r, where)), include),
    findFirst: async ({ where, include, orderBy }: any = {}) => {
      let rows = table(m).filter((r) => matches(r, where));
      if (orderBy) rows = sortRows(rows, orderBy);
      return withIncludes(m, rows[0], include);
    },
    findMany: async ({ where, include, orderBy, take }: any = {}) => {
      let rows = table(m).filter((r) => matches(r, where));
      if (orderBy) rows = sortRows(rows, orderBy);
      if (take) rows = rows.slice(0, take);
      return rows.map((r) => withIncludes(m, r, include));
    },
    count: async ({ where }: any = {}) => table(m).filter((r) => matches(r, where)).length,
    create: async ({ data }: any) => {
      const row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...(DEFAULTS[m] ?? {}), ...data };
      if (m === 'kycCase') row.submittedAt ??= new Date();
      table(m).push(row);
      return { ...row };
    },
    createMany: async ({ data }: any) => {
      for (const d of data) table(m).push({ id: randomUUID(), createdAt: new Date(), ...(DEFAULTS[m] ?? {}), ...d });
      return { count: data.length };
    },
    update: async ({ where, data }: any) => {
      const row = table(m).find((r) => matches(r, where));
      if (!row) throw Object.assign(new Error('not found'), { code: 'P2025' });
      applyData(row, data);
      return { ...row };
    },
    updateMany: async ({ where, data }: any) => {
      const rows = table(m).filter((r) => matches(r, where));
      rows.forEach((r) => applyData(r, data));
      return { count: rows.length };
    },
    upsert: async ({ where, create, update }: any) => {
      const row = table(m).find((r) => matches(r, where));
      if (row) {
        applyData(row, update);
        return { ...row };
      }
      const created = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...(DEFAULTS[m] ?? {}), ...create };
      table(m).push(created);
      return { ...created };
    },
    deleteMany: async ({ where }: any) => {
      const before = table(m).length;
      tables[m] = table(m).filter((r) => !matches(r, where));
      return { count: before - tables[m].length };
    },
    aggregate: async ({ where, _sum }: any) => {
      const rows = table(m).filter((r) => matches(r, where));
      const sum: Row = {};
      for (const k of Object.keys(_sum ?? {})) sum[k] = rows.reduce((a, r) => a + (r[k] ?? 0), 0);
      return { _sum: sum };
    },
  });
  const prisma: any = new Proxy(
    { tables, $transaction: async (fn: any) => fn(prisma), $queryRaw: async () => 1 },
    { get: (target: any, prop: string) => (prop in target ? target[prop] : (target[prop] = delegate(prop))) },
  );
  return prisma;
}

function sortRows(rows: Row[], orderBy: any): Row[] {
  const spec = Array.isArray(orderBy) ? orderBy[0] : orderBy;
  const [k, dir] = Object.entries(spec)[0] as [string, string];
  return [...rows].sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0) * (dir === 'desc' ? -1 : 1));
}
