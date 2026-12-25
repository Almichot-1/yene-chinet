import { randomUUID } from 'crypto';

/**
 * Minimal in-memory Prisma for unit tests: unique constraints (P2002),
 * where operators, increments, orderBy, aggregate, and $transaction with rollback.
 */
type Row = Record<string, any>;

const UNIQUE: Record<string, string[][]> = {
  payment: [['id'], ['orderId'], ['txRef']],
  paymentAttempt: [['id'], ['txRef']],
  refund: [['id'], ['reference'], ['paymentId', 'source']],
  webhookEvent: [['id'], ['eventKey']],
  idempotencyKey: [['key', 'scope']],
  reconciliationRun: [['id']],
  wallet: [['id'], ['userId'], ['ledgerAccountId']],
  ledgerAccount: [['id'], ['code']],
  ledgerTransaction: [['id'], ['reference']],
  ledgerEntry: [['id']],
  withdrawal: [['id']],
  withdrawalMethod: [['id']],
  payoutBatch: [['id']],
  outboxEvent: [['id']],
  processedEvent: [['eventId', 'consumer']],
};

const COMPOUND: Record<string, string[]> = {
  key_scope: ['key', 'scope'],
  paymentId_source: ['paymentId', 'source'],
  eventId_consumer: ['eventId', 'consumer'],
};

const DEFAULTS: Record<string, () => Row> = {
  payment: () => ({ status: 'PENDING', provider: 'CHAPA', refundedSantim: 0, disputeHold: false, currency: 'ETB', txRef: null, orderCancelledAt: null, failureReason: null, succeededAt: null }),
  paymentAttempt: () => ({ status: 'INITIATED', checkoutUrl: null, providerResponse: null, verifiedAt: null }),
  refund: () => ({ status: 'PENDING', attempts: 0, driverAdjustmentSantim: 0, lastError: null, completedAt: null, reason: null }),
  webhookEvent: () => ({ outcome: 'RECEIVED', provider: 'CHAPA', error: null }),
  wallet: () => ({ balanceSantim: 0, currency: 'ETB' }),
  ledgerAccount: () => ({ ownerUserId: null }),
  ledgerTransaction: () => ({ holdStatus: null, orderId: null, paymentId: null, reversesId: null, description: null, createdBy: null }),
  withdrawal: () => ({ status: 'PENDING', currency: 'ETB', bankReference: null, transactionId: null, rejectionReason: null, processedAt: null, ledgerTxId: null }),
  withdrawalMethod: () => ({ isDefault: false }),
  outboxEvent: () => ({ status: 'PENDING', attempts: 0 }),
  reconciliationRun: () => ({ status: 'RUNNING', checkedCount: 0, mismatchCount: 0, fixedCount: 0 }),
};

const isOp = (v: any) => v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v);
const cmp = (a: any, b: any) => (a instanceof Date ? a.getTime() : a) - (b instanceof Date ? b.getTime() : b);
const eq = (a: any, b: any) => (a instanceof Date || b instanceof Date ? new Date(a).getTime() === new Date(b).getTime() : (a ?? null) === (b ?? null));

function matchValue(value: any, cond: any): boolean {
  if (!isOp(cond)) return eq(value, cond);
  for (const [op, arg] of Object.entries(cond)) {
    if (op === 'in' && !(arg as any[]).some((x) => eq(value, x))) return false;
    if (op === 'notIn' && (arg as any[]).some((x) => eq(value, x))) return false;
    if (op === 'not' && (isOp(arg) ? matchValue(value, arg) : eq(value, arg))) return false;
    if (op === 'equals' && !eq(value, arg)) return false;
    if (op === 'gt' && !(value != null && cmp(value, arg) > 0)) return false;
    if (op === 'gte' && !(value != null && cmp(value, arg) >= 0)) return false;
    if (op === 'lt' && !(value != null && cmp(value, arg) < 0)) return false;
    if (op === 'lte' && !(value != null && cmp(value, arg) <= 0)) return false;
    if (op === 'contains' && !String(value ?? '').toLowerCase().includes(String(arg).toLowerCase())) return false;
  }
  return true;
}

export function matches(row: Row, where: Row = {}): boolean {
  for (const [k, cond] of Object.entries(where ?? {})) {
    if (cond === undefined) continue;
    if (k === 'OR') { if (!(cond as Row[]).some((w) => matches(row, w))) return false; continue; }
    if (k === 'AND') { if (!(cond as Row[]).every((w) => matches(row, w))) return false; continue; }
    if (k === 'NOT') { if (matches(row, cond)) return false; continue; }
    if (COMPOUND[k]) { if (!COMPOUND[k].every((f) => eq(row[f], cond[f]))) return false; continue; }
    if (!matchValue(row[k], cond)) return false;
  }
  return true;
}

function applyData(row: Row, data: Row): Row {
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (isOp(v) && ('increment' in v || 'decrement' in v)) {
      row[k] = (row[k] ?? 0) + ((v as any).increment ?? 0) - ((v as any).decrement ?? 0);
    } else row[k] = v;
  }
  row.updatedAt = new Date();
  return row;
}

function p2002(model: string, fields: string[]) {
  const err: any = new Error(`Unique constraint failed on ${model}(${fields.join(',')})`);
  err.code = 'P2002';
  err.meta = { target: fields };
  return err;
}

let clock = 0;
const now = () => new Date(Date.now() + clock++);

class Delegate {
  constructor(private readonly db: FakePrisma, private readonly model: string) {}
  private get rows(): Row[] {
    return (this.db.tables[this.model] ??= []);
  }
  private checkUnique(row: Row, ignore?: Row) {
    for (const fields of UNIQUE[this.model] ?? [['id']]) {
      if (fields.some((f) => row[f] === null || row[f] === undefined)) continue;
      if (this.rows.some((r) => r !== ignore && fields.every((f) => eq(r[f], row[f])))) throw p2002(this.model, fields);
    }
  }
  async findUnique({ where }: Row) { return this.clone(this.rows.find((r) => matches(r, where)) ?? null); }
  async findUniqueOrThrow(args: Row) { const r = await this.findUnique(args); if (!r) throw Object.assign(new Error('not found'), { code: 'P2025' }); return r; }
  async findFirst(args: Row = {}) { return (await this.findMany({ ...args, take: 1 }))[0] ?? null; }
  async findMany(args: Row = {}) {
    let out = this.rows.filter((r) => matches(r, args.where));
    const orders = args.orderBy ? (Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy]) : [];
    out = [...out].sort((a, b) => {
      for (const o of orders) {
        const [f, dir] = Object.entries(o)[0] as [string, string];
        const c = cmp(a[f] ?? 0, b[f] ?? 0);
        if (c !== 0) return dir === 'desc' ? -c : c;
      }
      return 0;
    });
    if (args.skip) out = out.slice(args.skip);
    if (args.take !== undefined) out = out.slice(0, args.take);
    return out.map((r) => this.clone(r));
  }
  async create({ data }: Row) {
    const row: Row = { id: randomUUID(), ...(DEFAULTS[this.model]?.() ?? {}), createdAt: now(), updatedAt: now(), ...data };
    if (this.model === 'reconciliationRun') row.startedAt ??= now();
    if (this.model === 'webhookEvent') row.receivedAt ??= now();
    if (this.model === 'processedEvent') row.processedAt ??= now();
    this.checkUnique(row);
    this.rows.push(row);
    return this.clone(row);
  }
  async createMany({ data }: Row) { for (const d of data) await this.create({ data: d }); return { count: data.length }; }
  async update({ where, data }: Row) {
    const row = this.rows.find((r) => matches(r, where));
    if (!row) throw Object.assign(new Error(`${this.model} not found`), { code: 'P2025' });
    const next = applyData({ ...row }, data);
    this.checkUnique(next, row);
    Object.assign(row, next);
    return this.clone(row);
  }
  async updateMany({ where, data }: Row) {
    const hits = this.rows.filter((r) => matches(r, where));
    for (const r of hits) applyData(r, data);
    return { count: hits.length };
  }
  async upsert({ where, create, update }: Row) {
    const row = this.rows.find((r) => matches(r, where));
    return row ? this.update({ where, data: update }) : this.create({ data: create });
  }
  async delete({ where }: Row) {
    const i = this.rows.findIndex((r) => matches(r, where));
    const [r] = this.rows.splice(i, 1);
    return r;
  }
  async deleteMany({ where }: Row = {}) {
    const keep = this.rows.filter((r) => !matches(r, where));
    const count = this.rows.length - keep.length;
    this.db.tables[this.model] = keep;
    return { count };
  }
  async count({ where }: Row = {}) { return this.rows.filter((r) => matches(r, where)).length; }
  async aggregate({ where, _sum, _count }: Row) {
    const rows = this.rows.filter((r) => matches(r, where));
    const res: Row = {};
    if (_sum) {
      res._sum = {};
      for (const f of Object.keys(_sum)) res._sum[f] = rows.length ? rows.reduce((a, r) => a + (r[f] ?? 0), 0) : null;
    }
    if (_count) res._count = { _all: rows.length };
    return res;
  }
  private clone<T>(r: T): T { return r ? { ...(r as any) } : r; }
}

export class FakePrisma {
  tables: Record<string, Row[]> = {};
  [model: string]: any;

  constructor() {
    for (const m of Object.keys(UNIQUE)) this[m] = new Delegate(this, m);
  }

  async $transaction(arg: any) {
    if (Array.isArray(arg)) return Promise.all(arg);
    const backup = structuredClone(this.tables);
    try {
      return await arg(this);
    } catch (err) {
      this.tables = backup; // rollback, like a real DB transaction
      throw err;
    }
  }
  async $executeRaw() { return 0; }
  async $executeRawUnsafe() { return 0; }
  async $queryRaw() { return [{ '?column?': 1 }]; }
  async $connect() {}
  async $disconnect() {}
}
