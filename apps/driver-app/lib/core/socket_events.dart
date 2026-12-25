/// Realtime Gateway event names (design 5.2 and 8.3).
///
/// Every server message is wrapped as
/// `{ eventId, type, timestamp, payload }` — use [SocketService.payloadOf].
/// Rooms are joined by the server from the access token (`user:<id>`,
/// `driver:<id>`); order rooms are requested with [subscribeOrder].
class SocketEvents {
  SocketEvents._();

  // server -> driver
  static const offerNew = 'offer.new';
  static const offerCancelled = 'offer.cancelled';
  static const tripAssigned = 'trip.assigned';
  static const tripStatus = 'trip.status';
  static const orderStatus = 'order.status';
  static const notificationNew = 'notification.new';

  // client -> server
  static const subscribeOrder = 'subscribe.order';
  static const unsubscribeOrder = 'unsubscribe.order';
}
