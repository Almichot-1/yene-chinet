import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles } from '@yc/auth-kit';
import { ok, zod } from '@yc/contracts';
import { z } from 'zod';
import { KycStorage, STORAGE } from '../../common/storage';
import { KycService } from '../kyc/kyc.service';
import { DocumentsService } from './documents.service';
import { DriverService, vehicleView } from './driver.service';
import { PresenceService } from './presence.service';
import { linkDocumentSchema, locationSchema, nearbySchema, onlineSchema, updateMeSchema, uploadUrlSchema, vehicleSchema, vehicleUpdateSchema } from './driver.dto';

/** /api/v1/drivers/* (design 5.5 module driver). */
@Controller('drivers')
export class DriverController {
  constructor(
    private readonly drivers: DriverService,
    private readonly documents: DocumentsService,
    private readonly presence: PresenceService,
    private readonly kyc: KycService,
    @Inject(STORAGE) private readonly storage: KycStorage,
  ) {}

  @Get('me')
  @Roles('DRIVER')
  async me(@CurrentUser() user: AuthUser) {
    return ok(await this.drivers.profile(user.id));
  }

  @Patch('me')
  @Roles('DRIVER')
  async updateMe(@CurrentUser() user: AuthUser, @Body(zod(updateMeSchema)) body: z.infer<typeof updateMeSchema>) {
    return ok(await this.drivers.updateMe(user.id, body), 'Profile updated');
  }

  @Get('me/vehicles')
  @Roles('DRIVER')
  async myVehicles(@CurrentUser() user: AuthUser) {
    return ok(await this.drivers.myVehicles(user.id));
  }

  /** Add a vehicle. Optional document keys open VEHICLE_REGISTRATION / VEHICLE_INSURANCE cases. */
  @Post('me/vehicles')
  @Roles('DRIVER')
  async addVehicle(@CurrentUser() user: AuthUser, @Body(zod(vehicleSchema)) body: z.infer<typeof vehicleSchema>) {
    const regKey = body.registrationFileKey ?? body.ownershipFileKey;
    for (const key of [regKey, body.insuranceFileKey]) if (key) await this.documents.verifyKey(key, user.id);
    const vehicle = await this.drivers.addVehicle(user.id, { ...body, vehicleCategoryCode: body.vehicleCategoryCode ?? body.vehicleCategory ?? null });
    const cases: unknown[] = [];
    if (regKey) {
      const doc = await this.documents.link({ driverId: user.id, vehicleId: vehicle.id, type: body.registrationFileKey ? 'VEHICLE_REGISTRATION' : 'VEHICLE_OWNERSHIP', fileKey: regKey, uploadedBy: user.id });
      cases.push(this.kyc.caseView(await this.kyc.open({ type: 'VEHICLE_REGISTRATION', ownerType: 'DRIVER', ownerId: user.id, vehicleId: vehicle.id, documentIds: [doc.id], openedBy: user.id, openedByRole: user.role })));
    }
    if (body.insuranceFileKey) {
      const doc = await this.documents.link({ driverId: user.id, vehicleId: vehicle.id, type: 'VEHICLE_INSURANCE', fileKey: body.insuranceFileKey, expiresAt: body.insuranceExpiresAt ?? null, uploadedBy: user.id });
      cases.push(this.kyc.caseView(await this.kyc.open({ type: 'VEHICLE_INSURANCE', ownerType: 'DRIVER', ownerId: user.id, vehicleId: vehicle.id, documentIds: [doc.id], openedBy: user.id, openedByRole: user.role })));
    }
    return ok({ ...vehicleView(vehicle), kycCases: cases }, 'Vehicle added');
  }

  @Patch('me/vehicles/:id')
  @Roles('DRIVER')
  async updateVehicle(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body(zod(vehicleUpdateSchema)) body: z.infer<typeof vehicleUpdateSchema>) {
    return ok(await this.drivers.updateVehicle(user.id, id, { ...body, vehicleCategoryCode: body.vehicleCategoryCode ?? body.vehicleCategory ?? undefined } as any), 'Vehicle updated');
  }

  /** Pre-signed upload for a KYC file (replaces the old ImgBB upload proxy). */
  @Post('me/documents/upload-url')
  @Roles('DRIVER')
  async uploadUrl(@CurrentUser() user: AuthUser, @Body(zod(uploadUrlSchema)) body: z.infer<typeof uploadUrlSchema>) {
    return ok(await this.storage.presignUpload({ kind: 'document', prefix: 'kyc', ownerId: user.id, contentType: body.contentType, sizeBytes: body.sizeBytes }));
  }

  /** Link an uploaded file to a document type (design 5.5). */
  @Post('me/documents')
  @Roles('DRIVER')
  async linkDocument(@CurrentUser() user: AuthUser, @Body(zod(linkDocumentSchema)) body: z.infer<typeof linkDocumentSchema>) {
    await this.drivers.ensureDriver(user.id);
    const file = await this.documents.verifyKey(body.fileKey, user.id);
    const doc = await this.documents.link({ driverId: user.id, ...body, uploadedBy: user.id });
    void file;
    return ok(await this.documents.view(doc), 'Document saved');
  }

  @Post('me/online')
  @Roles('DRIVER')
  @HttpCode(200)
  async online(@CurrentUser() user: AuthUser, @Body(zod(onlineSchema)) body: z.infer<typeof onlineSchema>) {
    await this.drivers.ensureDriver(user.id);
    return ok(await this.presence.goOnline(user.id, body), 'You are online');
  }

  @Post('me/offline')
  @Roles('DRIVER')
  @HttpCode(200)
  async offline(@CurrentUser() user: AuthUser) {
    await this.drivers.ensureDriver(user.id);
    return ok(await this.presence.goOffline(user.id), 'You are offline');
  }

  /** Heartbeat with GPS and heading (every 30 s). */
  @Post('me/location')
  @Roles('DRIVER')
  @HttpCode(200)
  async location(@CurrentUser() user: AuthUser, @Body(zod(locationSchema)) body: z.infer<typeof locationSchema>) {
    return ok(await this.presence.heartbeat(user.id, body));
  }

  /** Old GET /drivers/me/eligibility. */
  @Get('me/eligibility')
  @Roles('DRIVER')
  async eligibility(@CurrentUser() user: AuthUser) {
    return ok(await this.drivers.eligibilityStatus(user.id));
  }

  /** Old GET /drivers/online-count (customer home screen). */
  @Get('online-count')
  async onlineCount() {
    return ok({ count: await this.presence.onlineCount() });
  }

  /** Old GET /drivers/nearby (customer map): anonymous positions only. */
  @Get('nearby')
  async nearby(@Query(zod(nearbySchema)) q: z.infer<typeof nearbySchema>) {
    return ok(await this.presence.nearby(q.lat, q.lng, q.radiusKm));
  }
}
