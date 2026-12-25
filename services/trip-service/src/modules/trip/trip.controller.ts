import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AuthUser, CurrentUser, Roles, isAdmin } from '@yc/auth-kit';
import { ok, paged, parsePage, zod } from '@yc/contracts';
import { z } from 'zod';
import { TrackingService } from '../tracking/tracking.service';
import { cancelSchema, deliverSchema, locationSchema, pickupSchema, positionSchema, uploadSchema } from './trip.dto';
import { TripService } from './trip.service';

const uuid = new ParseUUIDPipe();

/** /api/v1/trips/* (design 5.9) + old trip features kept here. */
@Controller('trips')
export class TripController {
  constructor(
    private readonly trips: TripService,
    private readonly tracking: TrackingService,
  ) {}

  /** Old GET /trips/my: the driver's own trips. */
  @Get('me')
  @Roles('DRIVER')
  async mine(@CurrentUser() user: AuthUser, @Query() q: Record<string, string>) {
    const page = parsePage(q);
    const { items, total } = await this.trips.listMine(user, q.status, page);
    return paged(items, { page: page.page, limit: page.limit, total });
  }

  @Get('by-order/:orderId')
  async byOrder(@Param('orderId', uuid) orderId: string, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.byOrderForUser(orderId, user));
  }

  @Get(':id')
  async get(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.getForUser(id, user));
  }

  @Post(':id/activate')
  @Roles('DRIVER')
  @HttpCode(200)
  async activate(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.activate(id, user), 'Trip started');
  }

  /** Same as POST, kept for the old app's PATCH /trips/:id/activate. */
  @Patch(':id/activate')
  @Roles('DRIVER')
  async activatePatch(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.activate(id, user), 'Trip started');
  }

  @Post(':id/arrive-pickup')
  @Roles('DRIVER')
  @HttpCode(200)
  async arrivePickup(@Param('id', uuid) id: string, @Body(zod(positionSchema)) body: z.infer<typeof positionSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.arrivePickup(id, user, body), 'Arrived at pickup');
  }

  @Post(':id/pickup')
  @Roles('DRIVER')
  @HttpCode(200)
  async pickup(@Param('id', uuid) id: string, @Body(zod(pickupSchema)) body: z.infer<typeof pickupSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.pickup(id, user, body), 'Pickup proof saved. Waiting for customer confirmation.');
  }

  @Post(':id/location')
  @Roles('DRIVER')
  @HttpCode(200)
  async location(@Param('id', uuid) id: string, @Body(zod(locationSchema)) body: z.infer<typeof locationSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.tracking.addLocations(id, user, body.points));
  }

  @Post(':id/arrive-dropoff')
  @Roles('DRIVER')
  @HttpCode(200)
  async arriveDropoff(@Param('id', uuid) id: string, @Body(zod(positionSchema)) body: z.infer<typeof positionSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.arriveDropoff(id, user, body), 'Arrived at drop-off');
  }

  @Post(':id/deliver')
  @Roles('DRIVER')
  @HttpCode(200)
  async deliver(@Param('id', uuid) id: string, @Body(zod(deliverSchema)) body: z.infer<typeof deliverSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.deliver(id, user, body), 'Delivery proof saved. Waiting for customer confirmation.');
  }

  @Post(':id/cancel')
  @Roles('DRIVER', 'ADMIN')
  @HttpCode(200)
  async cancel(@Param('id', uuid) id: string, @Body(zod(cancelSchema)) body: z.infer<typeof cancelSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.cancel(id, { id: user.id, role: user.role, isAdmin: isAdmin(user) }, body.reason), 'Trip cancelled');
  }

  /** Pre-signed upload for proof photos (replaces the old /trips/photos/upload-url and ImgBB). */
  @Post(':id/uploads')
  @Roles('DRIVER')
  async upload(@Param('id', uuid) id: string, @Body(zod(uploadSchema)) body: z.infer<typeof uploadSchema>, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.presignUpload(id, user, body));
  }

  @Get(':id/photos')
  async photos(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.trips.photos(id, user));
  }

  @Get(':id/location')
  async getLocation(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser) {
    return ok(await this.tracking.getLocation(id, user));
  }

  @Get(':id/route')
  async route(@Param('id', uuid) id: string, @CurrentUser() user: AuthUser, @Query('originLat') lat?: string, @Query('originLng') lng?: string) {
    return ok(await this.tracking.getRoute(id, user, lat != null ? Number(lat) : undefined, lng != null ? Number(lng) : undefined));
  }
}
