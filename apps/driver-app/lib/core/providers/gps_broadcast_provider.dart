import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../features/home/data/driver_repository.dart';
import '../../features/home/data/trip_repository.dart';
import '../../features/home/providers/online_status_provider.dart';
import '../../features/home/providers/trip_provider.dart';

class _LatestGpsPositionNotifier extends Notifier<LatLng?> {
  @override
  LatLng? build() => null;

  void update(LatLng pos) => state = pos;
}

final latestGpsPositionProvider =
    NotifierProvider<_LatestGpsPositionNotifier, LatLng?>(
      _LatestGpsPositionNotifier.new,
    );

final gpsBroadcastProvider = NotifierProvider<GpsBroadcastNotifier, void>(
  GpsBroadcastNotifier.new,
);

/// Location reporting over REST (design 5.5 and 5.9). The old socket
/// `gps:update` is gone:
/// - on a live trip, points are buffered and sent as a batch to
///   `POST /trips/:id/location` every 20 s (design: 15–30 s);
/// - otherwise, while online, a heartbeat goes to `POST /drivers/me/location`
///   every 30 s (Supply marks a driver OFFLINE after 90 s without one).
class GpsBroadcastNotifier extends Notifier<void> {
  StreamSubscription<Position>? _subscription;
  Timer? _flushTimer;
  Position? _lastPosition;
  Position? _lastBuffered;
  DateTime? _lastBufferedTime;
  DateTime? _lastHeartbeatTime;
  DateTime? _lastFlushTime;
  bool _starting = false;
  bool _flushing = false;
  String? _tripIdHint;
  String? _tripStatusHint;
  final List<Map<String, dynamic>> _buffer = [];

  static const double _minDistanceM = 10.0;
  static const Duration _minInterval = Duration(seconds: 3);
  static const Duration _batchInterval = Duration(seconds: 20);
  static const Duration _heartbeatInterval = Duration(seconds: 30);
  static const int _maxBuffer = 100;

  /// Screen statuses (see Trip.legacyStatus) during which the trip is live.
  static const Set<String> _liveTripStatuses = {
    'assigned',
    'driver_arriving',
    'arrived_at_pickup',
    'cargo_picked',
    'in_transit',
    'arrived_at_dropoff',
  };

  @override
  void build() {
    ref.onDispose(() => stopBroadcast());
  }

  Future<void> startBroadcast() async {
    if (_subscription != null || _starting) return;
    _starting = true;

    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) return;

      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
        if (permission == LocationPermission.denied) return;
      }
      if (permission == LocationPermission.deniedForever) return;

      _subscription = Geolocator.getPositionStream(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          distanceFilter: 10,
        ),
      ).listen(_onPosition);
      // Periodic tick: flushes trip batches and sends heartbeats even when the
      // device is stationary (the position stream only fires on movement).
      _flushTimer ??= Timer.periodic(const Duration(seconds: 10), (_) => _tick());
    } catch (_) {
      // Permission or stream error — location reporting won't run.
    } finally {
      _starting = false;
    }
  }

  void bindTrip({required String tripId, String? status}) {
    _tripIdHint = tripId;
    _tripStatusHint = status;
    if (kDebugMode) {
      debugPrint(
        'GpsBroadcast bound to tripId=$tripId'
        '${status == null ? '' : ' status=$status'}',
      );
    }
  }

  void clearTripBinding() {
    _tripIdHint = null;
    _tripStatusHint = null;
  }

  ({String? id, String? status}) _currentTrip() {
    final activeTrip = ref.read(activeTripProvider).asData?.value;
    return (id: activeTrip?.id ?? _tripIdHint, status: activeTrip?.status ?? _tripStatusHint);
  }

  bool _onLiveTrip() {
    final t = _currentTrip();
    return t.id != null && t.id!.isNotEmpty && t.status != null && _liveTripStatuses.contains(t.status);
  }

  void _onPosition(Position position) {
    _lastPosition = position;
    ref.read(latestGpsPositionProvider.notifier).update(
          LatLng(position.latitude, position.longitude),
        );

    if (_onLiveTrip()) {
      if (_lastBuffered != null) {
        final distance = Geolocator.distanceBetween(
          _lastBuffered!.latitude,
          _lastBuffered!.longitude,
          position.latitude,
          position.longitude,
        );
        final elapsed = DateTime.now().difference(_lastBufferedTime!);
        if (distance < _minDistanceM && elapsed < _minInterval) return;
      }
      _buffer.add(_point(position));
      if (_buffer.length > _maxBuffer) _buffer.removeAt(0);
      _lastBuffered = position;
      _lastBufferedTime = DateTime.now();
    }
    _tick();
  }

  Map<String, dynamic> _point(Position p) => {
        'lat': p.latitude,
        'lng': p.longitude,
        if (p.heading >= 0 && p.heading <= 360) 'heading': p.heading,
        // Position.speed is m/s; the trip API takes km/h.
        if (p.speed >= 0) 'speedKmh': double.parse((p.speed * 3.6).toStringAsFixed(1)),
        if (p.accuracy >= 0) 'accuracy': p.accuracy,
        'recordedAt': (p.timestamp).toUtc().toIso8601String(),
      };

  void _tick() {
    final now = DateTime.now();
    if (_onLiveTrip()) {
      final due = _lastFlushTime == null || now.difference(_lastFlushTime!) >= _batchInterval;
      if (due && _buffer.isNotEmpty) unawaited(_flushTrip());
      // A live trip also keeps the driver's presence fresh.
      if (_lastHeartbeatTime == null || now.difference(_lastHeartbeatTime!) >= _heartbeatInterval) {
        unawaited(_heartbeat());
      }
      return;
    }
    if (!ref.read(onlineStatusProvider)) return;
    if (_lastHeartbeatTime == null || now.difference(_lastHeartbeatTime!) >= _heartbeatInterval) {
      unawaited(_heartbeat());
    }
  }

  Future<void> _flushTrip() async {
    if (_flushing) return;
    final tripId = _currentTrip().id;
    if (tripId == null || _buffer.isEmpty) return;
    _flushing = true;
    _lastFlushTime = DateTime.now();
    final batch = List<Map<String, dynamic>>.of(_buffer);
    try {
      await ref.read(tripRepositoryProvider).sendLocations(tripId, batch);
      _buffer.removeRange(0, batch.length.clamp(0, _buffer.length));
    } catch (e) {
      if (kDebugMode) debugPrint('Trip location batch failed (kept for retry): $e');
    } finally {
      _flushing = false;
    }
  }

  Future<void> _heartbeat() async {
    final p = _lastPosition;
    if (p == null) return;
    _lastHeartbeatTime = DateTime.now();
    try {
      await ref.read(driverRepositoryProvider).sendHeartbeat(
            lat: p.latitude,
            lng: p.longitude,
            heading: p.heading >= 0 ? p.heading : null,
            speed: p.speed >= 0 ? p.speed : null,
            accuracy: p.accuracy >= 0 ? p.accuracy : null,
          );
    } catch (e) {
      if (kDebugMode) debugPrint('Presence heartbeat failed: $e');
    }
  }

  void stopBroadcast() {
    _subscription?.cancel();
    _subscription = null;
    _flushTimer?.cancel();
    _flushTimer = null;
    _buffer.clear();
    _lastPosition = null;
    _lastBuffered = null;
    _lastBufferedTime = null;
    _lastHeartbeatTime = null;
    _lastFlushTime = null;
    _starting = false;
    clearTripBinding();
  }

  /// Immediately send the current fix as a heartbeat so Supply's GEO index is
  /// seeded right away (e.g. on going online).
  Future<void> publishCurrentPosition() async {
    try {
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
        ),
      );
      _lastPosition = position;
      ref.read(latestGpsPositionProvider.notifier).update(
            LatLng(position.latitude, position.longitude),
          );
    } catch (_) {
      // keep the last known fix
    }
    if (!ref.read(onlineStatusProvider)) return;
    await _heartbeat();
  }
}
