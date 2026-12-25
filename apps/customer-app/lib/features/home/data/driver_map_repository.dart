import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';

import '../../../core/api_client.dart';
import '../../../core/api_exceptions.dart';
import '../../../core/network_error_mapper.dart';

/// A single anonymous nearby-driver marker on the discovery map (C-11).
///
/// Identity is intentionally absent: the backend returns only coordinates +
/// distance so no driver PII is exposed to customers browsing the map.
class NearbyDriverMarker {
  final double latitude;
  final double longitude;
  final double distanceKm;

  const NearbyDriverMarker({
    required this.latitude,
    required this.longitude,
    required this.distanceKm,
  });

  LatLng get location => LatLng(latitude, longitude);
}

abstract class DriverMapRepository {
  Future<List<NearbyDriverMarker>> getNearbyDrivers({
    required double latitude,
    required double longitude,
    double radiusKm = 10,
  });
}

class ApiDriverMapRepository implements DriverMapRepository {
  final ApiClient _api;

  ApiDriverMapRepository(this._api);

  @override
  Future<List<NearbyDriverMarker>> getNearbyDrivers({
    required double latitude,
    required double longitude,
    double radiusKm = 10,
  }) async {
    try {
      final response = await _api.get<List<NearbyDriverMarker>>(
        '/drivers/nearby',
        queryParameters: {
          'lat': latitude.toString(),
          'lng': longitude.toString(),
          'radiusKm': radiusKm.toString(),
        },
        fromJsonListT: (list) =>
            list.whereType<Map<String, dynamic>>().map((item) {
          final lat = (item['latitude'] as num?)?.toDouble();
          final lng = (item['longitude'] as num?)?.toDouble();
          final distance = (item['distanceKm'] as num?)?.toDouble();
          return NearbyDriverMarker(
            latitude: lat ?? 0,
            longitude: lng ?? 0,
            distanceKm: distance ?? 0,
          );
        }).toList(),
      );
      return response.data ?? <NearbyDriverMarker>[];
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getNearbyDrivers');
      // The discovery map is public/guest-accessible. A 401 (e.g. a session
      // that dies mid-poll) should not surface a scary "authorization required"
      // error; guests simply see whatever public markers are available.
      if (e is UnauthorizedException || e is ForbiddenException) {
        return <NearbyDriverMarker>[];
      }
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) throw Exception(friendlyKey);
      rethrow;
    }
  }
}

final driverMapRepositoryProvider = Provider<DriverMapRepository>((ref) {
  return ApiDriverMapRepository(ref.watch(apiClientProvider));
});
