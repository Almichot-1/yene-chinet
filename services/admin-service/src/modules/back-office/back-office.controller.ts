import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ApiError, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { config } from '../../config';
import { actionContext } from '../audit/audit.service';
import { DashboardService } from './dashboard.service';
import { ExportFormat, ExportsService, EXPORT_ENTITIES, isExportEntity } from './exports.service';
import { SettingsService } from './settings.service';
import { BackOfficeUsersService } from './users.service';

const exportSchema = z.object({
  entity: z.enum(EXPORT_ENTITIES),
  format: z.enum(['csv', 'xlsx', 'CSV', 'XLSX']).default('csv'),
  filters: z.record(z.unknown()).optional(),
});

const broadcastSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(2000),
    role: z.string().trim().optional(),
    targetUserId: z.string().uuid().optional(),
    city: z.string().trim().max(100).optional(),
    orgId: z.string().uuid().optional(),
    channels: z.array(z.enum(['in_app', 'push', 'sms', 'email'])).optional(),
    metadata: z.record(z.unknown()).optional(),
  })
  .strict();

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Back office (design 5.12 admin endpoints) + old admin features owned here. */
@Controller('admin')
@Roles('ADMIN')
export class BackOfficeController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly users: BackOfficeUsersService,
    private readonly exportsSvc: ExportsService,
    private readonly settings: SettingsService,
  ) {}

  @Get('dashboard/summary')
  async summary() {
    const d = await this.dashboard.latest();
    return ok({ ...d.summary, sources: d.sources, computedAt: d.computedAt });
  }

  /** Old GET /admin/analytics/overview (money now in santim). */
  @Get('analytics/overview')
  async overview() {
    const d = await this.dashboard.latest();
    return ok({ ...d.overview, sources: d.sources, computedAt: d.computedAt });
  }

  @Get('analytics/revenue')
  async revenue(@Query('range') range = '30d') {
    return ok(await this.dashboard.revenue(range));
  }

  @Get('dispatch/map')
  async dispatchMap() {
    return ok(await this.users.dispatchMap());
  }

  /** Old GET /admin/fleet/live: array of driver positions. */
  @Get('fleet/live')
  async fleetLive() {
    return ok((await this.users.dispatchMap()).drivers);
  }

  /** Old GET /admin/ws/fleet: how to connect to live dispatch updates. */
  @Get('ws/fleet')
  wsInfo() {
    return ok({
      url: config.REALTIME_PUBLIC_URL,
      transport: 'socket.io',
      auth: 'handshake auth.token = access token (ADMIN joins the dispatch room automatically)',
      room: 'dispatch',
      events: ['dispatch.driver', 'driver.location', 'order.created', 'trip.status'],
    });
  }

  @Get('users')
  async listUsers(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.users.list(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('users/:id')
  async getUser(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.users.get(id));
  }

  @Post('exports')
  async createExport(@Body(zod(exportSchema)) body: z.infer<typeof exportSchema>, @CurrentUser() user: AuthUser, @Req() req: any) {
    const job = await this.exportsSvc.createJob(actionContext(req, user), body.entity, body.format.toUpperCase() as ExportFormat, req.headers.authorization, body.filters ?? {});
    return ok(job, 'Export job created');
  }

  /**
   * GET /admin/exports/:id — job status + signed download URL.
   * Old form GET /admin/exports/:entity?format=csv streams the file directly.
   */
  @Get('exports/:id')
  async getExport(@Param('id') id: string, @Query() q: Record<string, string>, @CurrentUser() user: AuthUser, @Req() req: any, @Res({ passthrough: true }) res: any) {
    if (UUID.test(id)) return ok(await this.exportsSvc.getJob(user, id));
    if (!isExportEntity(id)) throw ApiError.notFound('Export not found', 'EXPORT_NOT_FOUND');
    const format = (String(q.format ?? 'csv').toUpperCase() === 'XLSX' ? 'XLSX' : 'CSV') as ExportFormat;
    const { format: _f, page: _p, limit: _l, ...filters } = q;
    const file = await this.exportsSvc.exportNow(actionContext(req, user), id, format, req.headers.authorization, filters);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('X-Row-Count', String(file.rowCount));
    res.send(file.body);
  }

  @Get('settings')
  async getSettings() {
    return ok(await this.settings.get());
  }

  @Put('settings')
  @Roles('SUPER_ADMIN')
  async putSettings(@Body() body: unknown, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(await this.settings.update(actionContext(req, user), body, req.headers['x-reason']), 'Settings updated');
  }

  /** Old PATCH /admin/settings, same rules as PUT (Super Admin, audited). */
  @Patch('settings')
  @Roles('SUPER_ADMIN')
  async patchSettings(@Body() body: unknown, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(await this.settings.update(actionContext(req, user), body, req.headers['x-reason']), 'Settings updated');
  }

  @Post('broadcast')
  @HttpCode(200)
  async broadcast(@Body(zod(broadcastSchema)) body: z.infer<typeof broadcastSchema>, @CurrentUser() user: AuthUser, @Req() req: any) {
    return ok(await this.users.broadcast(actionContext(req, user), body, req.headers.authorization), 'Broadcast queued');
  }
}
