import { Body, Controller, Get, Headers, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ApiError, Idempotent, ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { uploadUrlSchema } from '../driver/driver.dto';
import { AgentService } from './agent.service';
import {
  adminCreateTaskSchema,
  agentDocumentSchema,
  agentOnlineSchema,
  agentStatusSchema,
  createAgentSchema,
  createTaskSchema,
  submitTaskSchema,
  taskDocumentSchema,
  taskVehicleSchema,
  territorySchema,
  visitSchema,
  withdrawalSchema,
} from './agent.dto';
import { KycStorage, STORAGE } from '../../common/storage';

/** /api/v1/agents/* (design 5.5 module agent). */
@Controller('agents')
@Roles('AGENT')
export class AgentController {
  constructor(
    private readonly agents: AgentService,
    @Inject(STORAGE) private readonly storage: KycStorage,
  ) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    return ok(await this.agents.profile(user.id));
  }

  /** Start work in territory. */
  @Post('me/online')
  @HttpCode(200)
  async online(@CurrentUser() user: AuthUser, @Body(zod(agentOnlineSchema)) body: z.infer<typeof agentOnlineSchema>) {
    return ok(await this.agents.goOnline(user.id, body), 'Work started');
  }

  @Post('me/offline')
  @HttpCode(200)
  async offline(@CurrentUser() user: AuthUser) {
    return ok(await this.agents.goOffline(user.id), 'Work stopped');
  }

  @Get('me/tasks')
  async tasks(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    return ok(await this.agents.tasks(user.id, status));
  }

  /** Register a driver on site (creates the driver account when missing). */
  @Post('me/tasks')
  async createTask(@CurrentUser() user: AuthUser, @Body(zod(createTaskSchema)) body: z.infer<typeof createTaskSchema>) {
    return ok(await this.agents.createTask(user.id, body), 'Onboarding task created');
  }

  @Post('me/tasks/:id/accept')
  @HttpCode(200)
  async accept(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.agents.accept(user.id, id), 'Task accepted');
  }

  /** Record field visit (GPS, notes, time). */
  @Post('me/tasks/:id/visit')
  async visit(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body(zod(visitSchema)) body: z.infer<typeof visitSchema>) {
    return ok(await this.agents.visit(user.id, id, body), 'Visit recorded');
  }

  @Post('me/tasks/:id/upload-url')
  async uploadUrl(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body(zod(uploadUrlSchema)) body: z.infer<typeof uploadUrlSchema>) {
    return ok(await this.agents.uploadUrl(user.id, id, body));
  }

  @Post('me/tasks/:id/documents')
  async addDocument(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body(zod(taskDocumentSchema)) body: z.infer<typeof taskDocumentSchema>) {
    return ok(await this.agents.addDocument(user.id, id, body), 'Document saved');
  }

  @Post('me/tasks/:id/vehicle')
  async addVehicle(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body(zod(taskVehicleSchema)) body: z.infer<typeof taskVehicleSchema>) {
    return ok(await this.agents.addVehicle(user.id, id, { ...body, vehicleCategoryCode: body.vehicleCategoryCode ?? body.vehicleCategory ?? null }), 'Vehicle added');
  }

  /** Open the KYC cases for the driver in this task. */
  @Post('me/tasks/:id/submit')
  @HttpCode(200)
  async submit(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body(zod(submitTaskSchema)) body: z.infer<typeof submitTaskSchema>) {
    return ok(await this.agents.submit(user.id, id, body), 'Task submitted for KYC review');
  }

  @Get('me/commissions')
  async commissions(@CurrentUser() user: AuthUser, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.agents.commissions(user.id, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Request commission payout (calls Payment and Wallet). */
  @Post('me/withdrawals')
  @Idempotent()
  async withdraw(@CurrentUser() user: AuthUser, @Body(zod(withdrawalSchema)) body: z.infer<typeof withdrawalSchema>, @Headers('idempotency-key') key?: string) {
    if (!key) throw ApiError.badRequest('Idempotency-Key header is required', undefined, 'IDEMPOTENCY_KEY_REQUIRED');
    return ok(await this.agents.withdraw(user.id, body, key), 'Withdrawal requested');
  }

  /** Agent's own identity documents (for the AGENT_IDENTITY KYC case). */
  @Post('me/documents/upload-url')
  async ownUploadUrl(@CurrentUser() user: AuthUser, @Body(zod(uploadUrlSchema)) body: z.infer<typeof uploadUrlSchema>) {
    return ok(await this.storage.presignUpload({ kind: 'document', prefix: 'kyc', ownerId: user.id, contentType: body.contentType, sizeBytes: body.sizeBytes }));
  }

  @Post('me/documents')
  async ownDocument(@CurrentUser() user: AuthUser, @Body(zod(agentDocumentSchema)) body: z.infer<typeof agentDocumentSchema>) {
    return ok(await this.agents.addOwnDocument(user.id, body), 'Document saved');
  }
}

@Controller('admin/agents')
@Roles('ADMIN')
export class AgentAdminController {
  constructor(private readonly agents: AgentService) {}

  @Get()
  async list(@Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.agents.adminList(q, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  /** Create agent account (calls Identity). */
  @Post()
  async create(@Body(zod(createAgentSchema)) body: z.infer<typeof createAgentSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.agents.adminCreate(body, user.id), 'Agent created');
  }

  @Get(':id')
  async get(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.agents.profile(id));
  }

  /** Approve, suspend, or block agent. */
  @Patch(':id/status')
  async status(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(agentStatusSchema)) body: z.infer<typeof agentStatusSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.agents.setStatus(id, body.status, user.id, body.reason), 'Agent status updated');
  }

  @Post(':id/territories')
  async territory(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(territorySchema)) body: z.infer<typeof territorySchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.agents.assignTerritory(id, body, user.id), 'Territory assigned');
  }

  /** Assign an onboarding task to an agent. */
  @Post(':id/tasks')
  async task(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(adminCreateTaskSchema)) body: z.infer<typeof adminCreateTaskSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.agents.adminCreateTask(id, body, user.id), 'Task assigned');
  }
}
