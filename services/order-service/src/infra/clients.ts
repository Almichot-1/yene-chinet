import { Injectable } from '@nestjs/common';
import { InternalClient } from '@yc/auth-kit';
import { ServiceName, serviceUrl } from '@yc/config';
import { config } from '../config';

const make = (target: ServiceName) =>
  new InternalClient({ caller: config.SERVICE_NAME, target, baseUrl: serviceUrl(target), secret: config.INTERNAL_SERVICE_SECRET });

/** Sync REST clients to the services Order calls (design 6.1, CONVENTIONS 7). */
@Injectable()
export class ServiceClients {
  readonly payment = make('payment-service');
  readonly trip = make('trip-service');
  readonly identity = make('identity-service');
  readonly supply = make('supply-service');
  readonly notification = make('notification-service');
  readonly matching = make('matching-service');
}
