import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/socket_events.dart';
import 'socket_provider.dart';

class TripStatus {
  /// The id the listener was started with (trip id, or order id when the
  /// trip is not known yet). Screens compare against it.
  final String tripId;

  /// Raw status from the server: trip lifecycle (DRIVER_EN_ROUTE, ...) for
  /// `trip.status`, order status (ASSIGNED, DELIVERED, ...) for `order.status`.
  final String status;

  const TripStatus({required this.tripId, required this.status});
}

final tripStatusProvider =
    NotifierProvider<TripStatusNotifier, TripStatus?>(
  TripStatusNotifier.new,
);

/// Follows `trip.status` and `order.status` for one order
/// (realtime-gateway room `order:{orderId}`, design 5.2 / 8.3).
class TripStatusNotifier extends Notifier<TripStatus?> {
  String? _listeningId;
  String? _tripId;
  String? _orderId;
  Function()? _offTrip;
  Function()? _offOrder;

  @override
  TripStatus? build() {
    ref.onDispose(() => _removeListener());
    return null;
  }

  /// [tripId] may be the order id when the trip is not assigned yet.
  void startListening(String tripId, {String? orderId}) {
    if (_listeningId == tripId) return;
    _removeListener();

    _listeningId = tripId;
    _tripId = tripId;
    _orderId = (orderId == null || orderId.isEmpty) ? tripId : orderId;

    final service = ref.read(socketServiceProvider);
    _offTrip = service.on(SocketEvents.tripStatus, _onUpdate);
    _offOrder = service.on(SocketEvents.orderStatus, _onUpdate);
    ref.read(socketProvider.notifier).subscribeOrder(_orderId!);
  }

  void stopListening() {
    if (_listeningId == null) return;
    final orderId = _orderId;
    _removeListener();
    if (orderId != null) ref.read(socketProvider.notifier).unsubscribeOrder(orderId);
  }

  void _onUpdate(dynamic data) {
    if (data is! Map) return;
    final tripId = data['tripId']?.toString();
    final orderId = data['orderId']?.toString();
    final status = data['status']?.toString();
    if (status == null || _listeningId == null) return;
    final matches = (tripId != null && tripId == _tripId) ||
        (orderId != null && orderId == _orderId);
    if (!matches) return;
    state = TripStatus(tripId: _listeningId!, status: status);
  }

  void _removeListener() {
    _offTrip?.call();
    _offOrder?.call();
    _offTrip = null;
    _offOrder = null;
    _listeningId = null;
    _tripId = null;
    _orderId = null;
  }
}
