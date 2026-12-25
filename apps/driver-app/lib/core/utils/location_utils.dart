import 'dart:math' show sin, cos, sqrt, atan2, pi;

/// Shared utility for location-based calculations.
///
/// Uses the Haversine formula to compute great-circle distances
/// between two latitude/longitude coordinate pairs.
class LocationUtils {
  static const double _earthRadiusKm = 6371.0;

  /// Returns the Haversine distance in kilometres between two points.
  ///
  /// Returns `null` if either point has coordinates (0, 0), which indicates
  /// that the coordinate values are unset or invalid.
  static double? haversineKm(
    double lat1,
    double lng1,
    double lat2,
    double lng2,
  ) {
    if ((lat1 == 0 && lng1 == 0) || (lat2 == 0 && lng2 == 0)) return null;
    final dLat = _toRadians(lat2 - lat1);
    final dLon = _toRadians(lng2 - lng1);
    final a = sin(dLat / 2) * sin(dLat / 2) +
        cos(_toRadians(lat1)) *
            cos(_toRadians(lat2)) *
            sin(dLon / 2) *
            sin(dLon / 2);
    final c = 2 * atan2(sqrt(a), sqrt(1 - a));
    return _earthRadiusKm * c;
  }

  static double _toRadians(double degree) => degree * pi / 180;
}
