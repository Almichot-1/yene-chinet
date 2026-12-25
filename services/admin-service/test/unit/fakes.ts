/** Minimal in-memory Prisma stand-in for the models the services touch. */
export function fakePrisma(seed: { disputes?: any[] } = {}) {
  const db = {
    disputes: [...(seed.disputes ?? [])],
    resolutions: [] as any[],
    outbox: [] as any[],
    audit: [] as any[],
    profiles: [] as any[],
    messages: [] as any[],
    evidence: [] as any[],
    reasons: [{ code: 'payment' }, { code: 'service' }, { code: 'damage' }, { code: 'other' }].map((r, i) => ({ ...r, label: r.code, isActive: true, sortOrder: i })),
  };
  let n = 0;
  const matchStatus = (row: any, where: any) => !where?.status || (where.status.in ? where.status.in.includes(row.status) : row.status === where.status);
  const withRelations = (d: any) => d && { ...d, evidence: db.evidence.filter((e) => e.disputeId === d.id), messages: db.messages.filter((m) => m.disputeId === d.id), resolution: db.resolutions.find((r) => r.disputeId === d.id) ?? null };
  const client: any = {
    db,
    dispute: {
      findUnique: async ({ where }: any) => withRelations(db.disputes.find((d) => d.id === where.id)) ?? null,
      findUniqueOrThrow: async ({ where }: any) => withRelations(db.disputes.find((d) => d.id === where.id)),
      findFirst: async ({ where }: any) => db.disputes.find((d) => d.orderId === where.orderId && d.openedById === where.openedById && matchStatus(d, where)) ?? null,
      create: async ({ data }: any) => {
        const { evidence, ...rest } = data;
        const d = { id: `d${++n}`, status: 'OPEN', currency: 'ETB', createdAt: new Date(), updatedAt: new Date(), ...rest };
        db.disputes.push(d);
        for (const e of evidence?.create ?? []) db.evidence.push({ id: `e${++n}`, disputeId: d.id, ...e });
        return withRelations(d);
      },
      update: async ({ where, data }: any) => withRelations(Object.assign(db.disputes.find((d) => d.id === where.id), data)),
      updateMany: async ({ where, data }: any) => {
        let count = 0;
        for (const d of db.disputes) if (d.id === where.id && matchStatus(d, where)) { Object.assign(d, data); count += 1; }
        return { count };
      },
      count: async () => db.disputes.length,
    },
    disputeResolution: { create: async ({ data }: any) => { const r = { id: `r${++n}`, ...data }; db.resolutions.push(r); return r; } },
    disputeReason: { findMany: async () => db.reasons, upsert: async () => undefined },
    disputeMessage: { create: async ({ data }: any) => { const m = { id: `m${++n}`, ...data }; db.messages.push(m); return m; } },
    disputeEvidence: { upsert: async ({ create }: any) => { db.evidence.push(create); return create; } },
    outboxEvent: { create: async ({ data }: any) => { db.outbox.push(data); return data; } },
    auditLog: {
      create: async ({ data }: any) => {
        if (data.eventId && db.audit.some((a) => a.eventId === data.eventId)) { const e: any = new Error('dup'); e.code = 'P2002'; throw e; }
        db.audit.push(data);
        return data;
      },
    },
    adminProfile: { upsert: async ({ create }: any) => { db.profiles.push(create); return create; } },
  };
  client.$transaction = async (fn: any) => fn(client);
  return client;
}

export const admin = { id: '00000000-0000-0000-0000-00000000000a', role: 'ADMIN', orgId: null, jti: 'j' } as any;
export const superAdmin = { id: '00000000-0000-0000-0000-00000000000b', role: 'SUPER_ADMIN', orgId: null, jti: 'j' } as any;
export const ctxOf = (actor: any) => ({ actor, ip: '127.0.0.1', userAgent: 'jest', requestId: 'req_1' });
