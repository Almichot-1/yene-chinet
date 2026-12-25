import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

import '../../../core/api_client.dart';
import '../models/trip.dart';

final tripRepositoryProvider = Provider<TripRepository>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return TripRepository(apiClient);
});

/// Driver trip operations — Trip and Tracking Service (design 5.9).
///
/// The old single `PATCH /trips/:id/status` is replaced by discrete actions:
/// arrive-pickup, pickup (proof), arrive-dropoff, deliver (proof), cancel,
/// activate. Photo values are storage keys from `POST /trips/:id/uploads`.
class TripRepository {
  final ApiClient _api;

  TripRepository(this._api);

  Future<TripListResponse> _list(Map<String, dynamic> params) async {
    final response = await _api.get<dynamic>('/trips/me', queryParameters: params);
    return TripListResponse.fromJson({
      'data': response.data,
      if (response.meta != null) 'meta': response.meta!.raw,
    });
  }

  /// Fetch the driver's active (ongoing) trips.
  Future<List<Trip>> getActiveTrips() async {
    final list = await _list({'status': 'active'});
    return list.trips;
  }

  /// Fetch trip history (completed + cancelled).
  Future<List<Trip>> getTripHistory({int page = 1, int limit = 20}) async {
    final list = await _list({'page': page, 'limit': limit, 'status': 'delivered,cancelled'});
    return list.trips;
  }

  /// Fetch trips, optionally filtered (old lower-case filters are accepted by the server).
  Future<TripListResponse> getTrips({String? status, int page = 1, int limit = 20}) {
    return _list({
      'page': page,
      'limit': limit,
      if (status != null) 'status': status,
    });
  }

  /// Get a single trip by ID.
  Future<Trip?> getTripById(String tripId) async {
    final response = await _api.get<Trip>('/trips/$tripId', fromJsonT: Trip.fromJson);
    return response.data;
  }

  Future<Trip> _action(String tripId, String action, {Map<String, dynamic>? body}) async {
    final response = await _api.post<Trip>(
      '/trips/$tripId/$action',
      data: body ?? const <String, dynamic>{},
      fromJsonT: Trip.fromJson,
    );
    if (response.data == null) {
      throw Exception('Trip action "$action" failed');
    }
    return response.data!;
  }

  Future<Map<String, dynamic>> _position() async {
    try {
      final p = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
      ).timeout(const Duration(seconds: 8));
      return {'lat': p.latitude, 'lng': p.longitude};
    } catch (_) {
      try {
        final last = await Geolocator.getLastKnownPosition();
        if (last != null) return {'lat': last.latitude, 'lng': last.longitude};
      } catch (_) {}
      return const {};
    }
  }

  /// `POST /trips/:id/arrive-pickup {lat,lng}` (GPS must be near the pickup).
  Future<Trip> arrivePickup(String tripId) async =>
      _action(tripId, 'arrive-pickup', body: await _position());

  /// `POST /trips/:id/arrive-dropoff {lat,lng}`.
  Future<Trip> arriveDropoff(String tripId) async =>
      _action(tripId, 'arrive-dropoff', body: await _position());

  /// `POST /trips/:id/cancel {reason}` (driver: only before pickup).
  Future<Trip> cancelTrip(String tripId, {String reason = 'Cancelled by driver'}) =>
      _action(tripId, 'cancel', body: {'reason': reason});

  /// Kept for screens written against the old status PATCH: maps a screen
  /// status to the matching discrete action.
  Future<Trip> updateTripStatus(
    String tripId,
    String newStatus, {
    List<String>? photoUrls,
  }) async {
    switch (newStatus) {
      case 'driver_arriving':
      case 'assigned':
        return activateScheduledTrip(tripId);
      case 'arrived_at_pickup':
        return arrivePickup(tripId);
      case 'cargo_picked':
        return confirmPickup(tripId, photoUrls ?? const []);
      case 'arrived_at_dropoff':
        return arriveDropoff(tripId);
      case 'delivered':
        return confirmDelivery(tripId, photoUrls ?? const []);
      case 'cancelled':
        return cancelTrip(tripId);
      default:
        throw Exception('Unsupported trip status change: $newStatus');
    }
  }

  /// Pickup proof. The old app went straight from "assigned" to "cargo picked",
  /// so arrive-pickup is sent first when the trip has not reached the pickup yet.
  /// The trip then waits for the customer's confirmation (or the 10-minute
  /// auto-confirm) before it moves to IN_TRANSIT.
  Future<Trip> confirmPickup(String tripId, List<String> photoUrls, {String? notes}) async {
    final current = await getTripById(tripId);
    final s = current?.designStatus ?? '';
    if (s == 'ASSIGNED' || s == 'DRIVER_EN_ROUTE') {
      await arrivePickup(tripId);
    }
    return _action(tripId, 'pickup', body: {
      'photoIds': photoUrls,
      if (notes != null && notes.isNotEmpty) 'notes': notes,
    });
  }

  /// Start a trip (old "activate scheduled trip"; also starts an ASSIGNED trip).
  Future<Trip> activateScheduledTrip(String tripId) => _action(tripId, 'activate');

  /// Fetch scheduled (upcoming) trips for the driver.
  Future<List<Trip>> getScheduledTrips() async {
    final list = await _list({'status': 'scheduled'});
    return list.trips.where((t) => t.status == 'scheduled').toList();
  }

  /// Delivery proof (`POST /trips/:id/deliver`). The trip becomes DELIVERED only
  /// after the customer confirms (or the 10-minute auto-confirm).
  Future<Trip> confirmDelivery(
    String tripId,
    List<String> photoUrls, {
    String? receiverName,
    String? signaturePhotoId,
  }) {
    return _action(tripId, 'deliver', body: {
      'photoIds': photoUrls,
      if (receiverName != null && receiverName.isNotEmpty) 'receiverName': receiverName,
      if (signaturePhotoId != null) 'signaturePhotoId': signaturePhotoId,
    });
  }

  /// Location batch while on a trip (`POST /trips/:id/location`, every 15–30 s).
  Future<void> sendLocations(String tripId, List<Map<String, dynamic>> points) async {
    if (points.isEmpty) return;
    await _api.post('/trips/$tripId/location', data: {'points': points});
  }

  /// `GET /trips/:id/route?originLat&originLng`.
  Future<Map<String, dynamic>?> getRoute(String tripId, {double? originLat, double? originLng}) async {
    final response = await _api.get<Map<String, dynamic>>(
      '/trips/$tripId/route',
      queryParameters: {
        if (originLat != null) 'originLat': originLat,
        if (originLng != null) 'originLng': originLng,
      },
    );
    return response.data;
  }
}
