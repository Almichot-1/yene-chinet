/**
 * Kafka topics (design Section 6.2). One topic per producing domain,
 * named `yc.<domain>.events`, plus a dead-letter topic `yc.<domain>.dlq`
 * (design Section 6.4).
 */
export const Topics = {
  IDENTITY: 'yc.identity.events',
  CUSTOMER: 'yc.customer.events',
  SUPPLY: 'yc.supply.events',
  FLEET: 'yc.fleet.events',
  ORDER: 'yc.order.events',
  MATCHING: 'yc.matching.events',
  TRIP: 'yc.trip.events',
  PAYMENT: 'yc.payment.events',
  NOTIFICATION: 'yc.notification.events',
  ADMIN: 'yc.admin.events',
} as const;

export type Topic = (typeof Topics)[keyof typeof Topics];

export const ALL_TOPICS: Topic[] = Object.values(Topics);

/** `yc.order.events` -> `yc.order.dlq` */
export const dlqTopicFor = (topic: string): string => topic.replace(/\.events$/, '.dlq');

export const ALL_DLQ_TOPICS: string[] = ALL_TOPICS.map(dlqTopicFor);
