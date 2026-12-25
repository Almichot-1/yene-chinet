import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';

import '../core/socket_events.dart';
import 'socket_provider.dart';

final driverLocationProvider =
    NotifierProvider<DriverLocationNotifier, LatLng?>(
      DriverLocationNotifier.new,
    );

/// Live truck position from `trip.location` on the order room
/// (payload: tripId, lat, lng, heading, speedKmh, etaMinutes — design 8.3).
class DriverLocationNotifier extends Notifier<LatLng?> {
  String? _listeningTripId;
  String? _orderId;
  Function()? _offHandle;

  /// Last ETA in minutes from the server, when known.
  int? etaMinutes;

  @override
  LatLng? build() {
    ref.onDispose(() => _removeListener());
    return null;
  }

  void startListening(String tripId, {String? orderId}) {
    if (_listeningTripId == tripId) return;
    _removeListener();

    _listeningTripId = tripId;
    _orderId = (orderId == null || orderId.isEmpty) ? tripId : orderId;

    _offHandle = ref
        .read(socketServiceProvider)
        .on(SocketEvents.tripLocation, _onDriverLocation);

    ref.read(socketProvider.notifier).subscribeOrder(_orderId!);
  }

  void stopListening() {
    if (_listeningTripId == null) return;
    final orderId = _orderId;
    _removeListener();
    if (orderId != null) ref.read(socketProvider.notifier).unsubscribeOrder(orderId);
    _listeningTripId = null;
    _orderId = null;
  }

  dynamic _onDriverLocation(dynamic data) {
    if (data is! Map) return null;
    final tripId = data['tripId']?.toString();
    // Only follow the trip this screen shows (the order room can outlive a
    // re-matched trip). When the listener was started with the order id the
    // trip id is unknown, so accept any trip of that order.
    if (tripId != null && _listeningTripId != null && _listeningTripId != _orderId && tripId != _listeningTripId) {
      return null;
    }
    final eta = data['etaMinutes'];
    if (eta is num) etaMinutes = eta.toInt();
    updateFromPayload(data);
    return null;
  }

  void updateFromPayload(Map data) {
    final lat =
        (data['lat'] as num?)?.toDouble() ??
        (data['latitude'] as num?)?.toDouble();
    final lng =
        (data['lng'] as num?)?.toDouble() ??
        (data['longitude'] as num?)?.toDouble();
    if (lat != null && lng != null) {
      state = LatLng(lat, lng);
    }
  }

  void _removeListener() {
    _offHandle?.call();
    _offHandle = null;
  }
}
