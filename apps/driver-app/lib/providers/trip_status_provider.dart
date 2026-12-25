import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/socket_events.dart';
import '../features/home/data/trip_repository.dart';
import '../features/home/models/trip.dart';
import '../features/home/providers/trip_provider.dart';
import '../services/socket_service.dart';
import 'socket_provider.dart';

class TripStatus {
  final String tripId;

  /// Screen-level status (see [Trip.legacyStatus]).
  final String status;

  const TripStatus({required this.tripId, required this.status});
}

final tripStatusProvider =
    NotifierProvider<TripStatusNotifier, TripStatus?>(
  TripStatusNotifier.new,
);

/// Listens for `trip.status` on the trip's order room (Realtime Gateway,
/// design 5.2). The room is requested with `subscribe.order {orderId}`; the
/// server allows it because this driver is assigned to the order.
class TripStatusNotifier extends Notifier<TripStatus?> {
  String? _listeningTripId;
  String? _orderId;
  Function()? _offHandle;

  @override
  TripStatus? build() {
    ref.onDispose(() => _removeListener());
    return null;
  }

  void startListening(String tripId) {
    if (_listeningTripId == tripId) return;
    _removeListener();

    _listeningTripId = tripId;

    _offHandle = ref.read(socketServiceProvider).on(
      SocketEvents.tripStatus,
      _onTripStatusUpdate,
    );
    _subscribeOrderFor(tripId);
  }

  Future<void> _subscribeOrderFor(String tripId) async {
    String? orderId;
    final active = ref.read(activeTripProvider).asData?.value;
    if (active != null && active.id == tripId && active.shipmentId.isNotEmpty) {
      orderId = active.shipmentId;
    } else {
      try {
        final trip = await ref.read(tripRepositoryProvider).getTripById(tripId);
        orderId = trip?.shipmentId;
      } catch (_) {}
    }
    if (orderId == null || orderId.isEmpty || _listeningTripId != tripId) return;
    _orderId = orderId;
    ref.read(socketServiceProvider).subscribeOrder(orderId);
  }

  void stopListening() {
    if (_listeningTripId == null) return;
    final orderId = _orderId;
    _removeListener();
    if (orderId != null) {
      ref.read(socketServiceProvider).unsubscribeOrder(orderId);
    }
  }

  void _onTripStatusUpdate(dynamic data) {
    final payload = SocketService.payloadOf(data);
    if (payload == null) return;
    final tripId = payload['tripId']?.toString();
    final status = payload['status']?.toString();
    if (tripId != null && status != null && tripId == _listeningTripId) {
      state = TripStatus(tripId: tripId, status: Trip.legacyStatus(status));
    }
  }

  void _removeListener() {
    _offHandle?.call();
    _offHandle = null;
    _listeningTripId = null;
    _orderId = null;
  }
}
