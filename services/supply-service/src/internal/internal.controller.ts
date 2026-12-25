import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Internal, InternalOr } from '@yc/auth-kit';
import { ApiError, ok, zod } from '@yc/contracts';
import { z } from 'zod';
import { PrismaService } from '../infra/prisma.service';
import { DriverService, vehicleView } from '../modules/driver/driver.service';
import { PresenceService } from '../modules/driver/presence.service';
import { KycService } from '../modules/kyc/kyc.service';
import { internalOpenCaseSchema } from '../modules/kyc/kyc.dto';

const lockSchema = z.object({ orderId: z.string().min(1), ttlSeconds: z.coerce.number().int().min(5).max(600).optional() });

/** Service-token-only routes (CONVENTIONS §7). Static paths come before `:id`. */
@Controller('internal')
@Internal()
export class InternalController {
  constructor(
    private readonly drivers: DriverService,
    private readonly presence: PresenceService,
    private readonly kyc: KycService,
    private readonly prisma: PrismaService,
  ) {}

  /** Eligible online drivers among candidate IDs (Matching, design 5.8 step 3). */
  @Get('drivers/eligible')
  async eligible(@Query() q: Record<string, string>) {
    const ids = (q.ids ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (ids.length > 500) throw ApiError.badRequest('Too many ids (max 500)');
    return ok(
      await this.drivers.eligible(ids, {
        vehicleCategory: q.vehicleCategory || null,
        weightKg: q.weightKg ? Number(q.weightKg) : null,
        volumeM3: q.volumeM3 ? Number(q.volumeM3) : null,
      }),
    );
  }

  /** Online drivers with position (dispatch map). */
  @Get('drivers/online')
  async online(@Query('city') city?: string) {
    return ok(await this.presence.onlineDrivers(city || undefined));
  }

  @Get('drivers/stats')
  async stats() {
    return ok(await this.drivers.stats());
  }

  /** Profile, vehicle, KYC state. */
  @Get('drivers/:id')
  @InternalOr('ADMIN')
  async driver(@Param('id', new ParseUUIDPipe()) id: string) {
    return ok(await this.drivers.snapshot(id));
  }

  /** Lock driver for an offer (TTL). */
  @Post('drivers/:id/lock')
  @HttpCode(200)
  async lock(@Param('id', new ParseUUIDPipe()) id: string, @Body(zod(lockSchema)) body: z.infer<typeof lockSchema>) {
    return ok({ locked: await this.presence.lock(id, body.orderId, body.ttlSeconds) });
  }

  @Delete('drivers/:id/lock')
  async unlock(@Param('id', new ParseUUIDPipe()) id: string, @Query('orderId') orderId?: string) {
    await this.presence.unlock(id, orderId || undefined);
    return ok({ locked: false });
  }

  @Get('vehicles/:id')
  async vehicle(@Param('id', new ParseUUIDPipe()) id: string) {
    const v = await this.prisma.vehicle.findUnique({ where: { id } });
    if (!v) throw ApiError.notFound('Vehicle not found', 'VEHICLE_NOT_FOUND');
    return ok(vehicleView(v));
  }

  /** Fleet opens org / org-truck cases ("verified through Supply KYC", design 5.6). */
  @Post('kyc/cases')
  async openForOrg(@Body(zod(internalOpenCaseSchema)) body: z.infer<typeof internalOpenCaseSchema>) {
    const c = await this.kyc.open({
      type: body.type,
      ownerType: 'FLEET_ORG',
      ownerId: body.orgId,
      vehicleId: body.vehicleId ?? null,
      fileKeys: body.fileKeys,
      notes: body.notes,
      openedBy: body.openedBy,
      openedByRole: 'FLEET_OWNER',
    });
    return ok(this.kyc.caseView(c));
  }
}
