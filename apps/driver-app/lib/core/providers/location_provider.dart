import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

/// Provides the driver's current GPS position as a one-shot [LatLng].
///
/// Returns `null` when:
/// - Location services are disabled on the device.
/// - The user denies the location permission.
/// - Permission is permanently denied.
/// - The underlying platform call fails for any other reason.
///
/// Invalidate this provider (e.g. via `ref.invalidate(driverLocationProvider)`)
/// to trigger a fresh GPS reading.
final driverLocationProvider = FutureProvider<LatLng?>((ref) async {
  try {
    final serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) return null;

    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied) return null;
    }

    if (permission == LocationPermission.deniedForever) return null;

    final position = await Geolocator.getCurrentPosition();
    return LatLng(position.latitude, position.longitude);
  } catch (_) {
    // GPS failure (timeout, no signal, etc.) — return null gracefully.
    return null;
  }
});
