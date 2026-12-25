/// Realtime Gateway event names (design 5.2 and 8.3).
///
/// Every server message is wrapped as `{ eventId, type, timestamp, payload }`;
/// [SocketService.on] hands handlers the `payload` map. Rooms are joined by
/// the server from the access token (`user:{id}`); the customer subscribes to
/// one order with [subscribeOrder] (checked against the token server-side).
class SocketEvents {
  SocketEvents._();

  /// Server -> customer: `{ orderId, status, at }` (order status machine 7.2).
  static const orderStatus = 'order.status';

  /// Server -> order room: `{ tripId, orderId, status, ... }` (trip lifecycle 5.9).
  static const tripStatus = 'trip.status';

  /// Server -> order room: `{ tripId, lat, lng, heading, speedKmh, etaMinutes }`.
  static const tripLocation = 'trip.location';

  /// Server -> user: `{ paymentId, orderId, status }`.
  static const paymentStatus = 'payment.status';

  /// Server -> user: `{ messageId, templateKey, title, body }`.
  static const notificationNew = 'notification.new';

  /// Client -> server: `{ orderId }`.
  static const subscribeOrder = 'subscribe.order';
  static const unsubscribeOrder = 'unsubscribe.order';
}
