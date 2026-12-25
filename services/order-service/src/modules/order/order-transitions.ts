import { Injectable } from '@nestjs/common';
import { ApiError } from '@yc/contracts';
import type { EventPayloads, EventType } from '@yc/events';
import { Outbox } from '@yc/kafka-kit';
import type { Tx } from '../../infra/prisma.service';
import { assertTransition, OrderActor } from './order-state.machine';
import type { OrderRecord } from './order.view';

export interface ActorRef {
  role: OrderActor;
  id?: string | null;
}

export type PendingEvent = { [K in EventType]: { type: K; payload: EventPayloads[K] } }[EventType];

export interface TransitionOptions {
  reason?: string | null;
  eventId?: string | null;
  /** Extra column updates written with the status change. */
  data?: Record<string, unknown>;
  /** Events to publish; each must be listed for this transition in the state table. */
  events?: PendingEvent[];
}

/**
 * The only place that writes orders.status. Inside the caller's transaction it:
 *  1. checks the move against the transition table (409 / 403),
 *  2. updates the row only if it is still in the expected state (optimistic lock),
 *  3. writes order_status_history (from, to, actor, reason, time),
 *  4. writes the transition's events to the outbox (design 6.4 transactional outbox).
 */
@Injectable()
export class OrderTransitions {
  constructor(private readonly outbox: Outbox) {}

  async apply(tx: Tx, order: Pick<OrderRecord, 'id' | 'status'>, to: string, actor: ActorRef, opts: TransitionOptions = {}) {
    const t = assertTransition(order.status, to, actor.role);
    for (const e of opts.events ?? []) {
      if (!t.events.includes(e.type)) {
        throw new Error(`Event ${e.type} is not declared for ${order.status} -> ${to}`);
      }
    }
    const updated = await tx.order.updateMany({
      where: { id: order.id, status: order.status },
      data: { ...(opts.data ?? {}), status: to },
    });
    if (updated.count === 0) {
      throw ApiError.conflict('The order changed at the same time. Please retry.', 'ORDER_STATE_CHANGED');
    }
    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: to,
        actorId: actor.id ?? null,
        actorRole: actor.role,
        reason: opts.reason ?? null,
        eventId: opts.eventId ?? null,
      },
    });
    for (const e of opts.events ?? []) {
      await this.outbox.add(tx, e.type, e.payload as any, { aggregateId: order.id, aggregateType: 'order', causationId: opts.eventId ?? null });
    }
    order.status = to;
  }

  /** History row for the very first status (order created as DRAFT). */
  async initial(tx: Tx, orderId: string, actor: ActorRef): Promise<void> {
    await tx.orderStatusHistory.create({ data: { orderId, fromStatus: null, toStatus: 'DRAFT', actorId: actor.id ?? null, actorRole: actor.role } });
  }
}
