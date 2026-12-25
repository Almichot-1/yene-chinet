import { Injectable } from '@nestjs/common';
import { AuthUser, isSuperAdmin } from '@yc/auth-kit';
import { ServiceName } from '@yc/config';
import { ApiError, LEGACY_ROLE_MAP } from '@yc/contracts';
import { config } from '../../config';
import { ClientsService } from '../../infra/clients.service';
import { logger } from '../../infra/messaging.module';
import { PrismaService } from '../../infra/prisma.service';
import { StorageService } from '../../infra/storage.provider';
import { ActionContext, AuditService } from '../audit/audit.service';
import { visibilityFilter } from '../audit/audit.policy';
import { toCsv, toXlsx } from './csv';

/** Old export entities + local ones. Data comes from the owning service (design 5.12). */
export const EXPORT_ENTITIES = ['users', 'drivers', 'requests', 'orders', 'trips', 'transactions', 'disputes', 'audit-logs'] as const;
export type ExportEntity = (typeof EXPORT_ENTITIES)[number];
export type ExportFormat = 'CSV' | 'XLSX';

const REMOTE: Record<string, { service: ServiceName; path: string; internal?: boolean }> = {
  users: { service: 'identity-service', path: '/internal/users', internal: true },
  drivers: { service: 'supply-service', path: '/admin/drivers' },
  requests: { service: 'order-service', path: '/admin/orders' },
  orders: { service: 'order-service', path: '/admin/orders' },
  trips: { service: 'trip-service', path: '/admin/trips' },
  transactions: { service: 'payment-service', path: '/admin/transactions' },
};

export const isExportEntity = (v: string): v is ExportEntity => (EXPORT_ENTITIES as readonly string[]).includes(v);

@Injectable()
export class ExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clients: ClientsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /** Pages through the owner's list endpoint until EXPORT_MAX_ROWS. */
  async fetchRows(entity: ExportEntity, viewer: AuthUser, authorization: string | undefined, filters: Record<string, unknown> = {}): Promise<Record<string, unknown>[]> {
    const max = config.EXPORT_MAX_ROWS;
    if (entity === 'disputes') {
      return (await this.prisma.dispute.findMany({ orderBy: { createdAt: 'desc' }, take: max, include: { resolution: true } })) as any;
    }
    if (entity === 'audit-logs') {
      return (await this.prisma.auditLog.findMany({ where: visibilityFilter(viewer.role), orderBy: { createdAt: 'desc' }, take: max })) as any;
    }
    const remote = REMOTE[entity];
    const params: Record<string, unknown> = { ...filters };
    if (entity === 'users' && typeof params.role === 'string') params.role = LEGACY_ROLE_MAP[params.role] ?? params.role;
    const rows: Record<string, unknown>[] = [];
    const limit = 100;
    for (let page = 1; rows.length < max; page += 1) {
      const body: any = remote.internal
        ? await this.clients.internalFull(remote.service, remote.path, { ...params, page, limit })
        : await this.clients.asUser(remote.service, 'GET', remote.path, authorization, { params: { ...params, page, limit } });
      const items: any[] = Array.isArray(body?.data) ? body.data : Array.isArray(body?.data?.items) ? body.data.items : [];
      rows.push(...items);
      const total = Number(body?.meta?.total ?? NaN);
      if (items.length < limit || (Number.isFinite(total) && rows.length >= total)) break;
    }
    return rows.slice(0, max);
  }

  async render(rows: Record<string, unknown>[], format: ExportFormat, entity: string): Promise<{ body: Buffer; contentType: string; ext: string }> {
    if (format === 'XLSX') {
      return { body: await toXlsx(rows, entity), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx' };
    }
    return { body: Buffer.from(toCsv(rows), 'utf8'), contentType: 'text/csv; charset=utf-8', ext: 'csv' };
  }

  /** Old GET /admin/exports/:entity?format=csv — synchronous download. */
  async exportNow(ctx: ActionContext, entity: ExportEntity, format: ExportFormat, authorization: string | undefined, filters: Record<string, unknown>) {
    const rows = await this.fetchRows(entity, ctx.actor, authorization, filters);
    const file = await this.render(rows, format, entity);
    await this.audit.record(ctx, { action: 'EXPORT_DOWNLOADED', entityType: 'export', entityId: null, after: { entity, format, rowCount: rows.length } });
    return { ...file, rowCount: rows.length, filename: `${entity}-${new Date().toISOString().slice(0, 10)}.${file.ext}` };
  }

  /** POST /admin/exports: creates a job and runs it in the background. */
  async createJob(ctx: ActionContext, entity: ExportEntity, format: ExportFormat, authorization: string | undefined, filters: Record<string, unknown>) {
    const job = await this.prisma.$transaction(async (tx) => {
      const j = await tx.exportJob.create({ data: { entity, format, requestedById: ctx.actor.id, filters: filters as any } });
      await this.audit.record(ctx, { action: 'EXPORT_CREATED', entityType: 'export_job', entityId: j.id, after: { entity, format, filters } }, tx);
      return j;
    });
    setImmediate(() => void this.runJob(job.id, ctx.actor, authorization));
    return job;
  }

  async runJob(jobId: string, viewer: AuthUser, authorization: string | undefined): Promise<void> {
    const job = await this.prisma.exportJob.findUnique({ where: { id: jobId } });
    if (!job) return;
    await this.prisma.exportJob.update({ where: { id: jobId }, data: { status: 'RUNNING' } });
    try {
      const rows = await this.fetchRows(job.entity as ExportEntity, viewer, authorization, (job.filters as any) ?? {});
      const file = await this.render(rows, job.format as ExportFormat, job.entity);
      const key = `exports/${job.requestedById}/${job.id}.${file.ext}`;
      await this.storage.put(key, file.body, file.contentType);
      await this.prisma.exportJob.update({ where: { id: jobId }, data: { status: 'DONE', fileKey: key, rowCount: rows.length, completedAt: new Date() } });
    } catch (err: any) {
      logger.error({ jobId, err: err?.message }, 'Export job failed');
      await this.prisma.exportJob.update({ where: { id: jobId }, data: { status: 'FAILED', error: String(err?.message ?? err).slice(0, 500), completedAt: new Date() } });
    }
  }

  /** GET /admin/exports/:id: job status and a short-lived download URL when done. */
  async getJob(viewer: AuthUser, id: string) {
    const job = await this.prisma.exportJob.findUnique({ where: { id } });
    if (!job || (job.requestedById !== viewer.id && !isSuperAdmin(viewer))) throw ApiError.notFound('Export not found', 'EXPORT_NOT_FOUND');
    const downloadUrl = job.status === 'DONE' && job.fileKey ? await this.storage.presignDownload(job.fileKey, 600).catch(() => null) : null;
    return { ...job, downloadUrl };
  }
}
