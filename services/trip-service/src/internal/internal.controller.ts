import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Internal } from '@yc/auth-kit';
import { ApiError, ok, zod } from '@yc/contracts';
import { z } from 'zod';
import { confirmationSchema, internalCancelSchema } from '../modules/trip/trip.dto';
import { TripService } from '../modules/trip/trip.service';
import { toTripView } from '../modules/trip/trip.view';

const uuid = new ParseUUIDPipe();

/** Service-token routes (CONVENTIONS §7 trip-service). */
@Controller('internal/trips')
@Internal()
export class InternalController {
  constructor(private readonly trips: TripService) {}

  @Get('active')
  async active() {
    return ok(await this.trips.activeTrips());
  }

  @Get('stats')
  async stats() {
    return ok(await this.trips.stats());
  }

  @Get('by-order/:orderId')
  async byOrder(@Param('orderId', uuid) orderId: string) {
    const trip = await this.trips.latestByOrder(orderId);
    if (!trip) throw ApiError.notFound('No trip for this order', 'TRIP_NOT_FOUND');
    return ok(toTripView(trip));
  }

  @Get(':id')
  async get(@Param('id', uuid) id: string) {
    return ok(toTripView(await this.trips.getTrip(id)));
  }

  /** Customer handover confirmation forwarded by order-service (confirm-pickup / confirm-delivery). */
  @Post(':id/confirmations')
  @HttpCode(200)
  async confirm(@Param('id', uuid) id: string, @Body(zod(confirmationSchema)) b: z.infer<typeof confirmationSchema>) {
    return ok(await this.trips.confirm(id, b.stage, { id: b.actorId ?? null, role: b.by === 'ADMIN' ? 'ADMIN' : 'CUSTOMER' }));
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@Param('id', uuid) id: string, @Body(zod(internalCancelSchema)) b: z.infer<typeof internalCancelSchema>) {
    return ok(await this.trips.cancel(id, { id: b.actorId ?? null, role: b.actorRole, isAdmin: true }, b.reason));
  }
}
