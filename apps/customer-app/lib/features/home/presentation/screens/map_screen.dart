import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../../../core/config.dart';
import '../../../../core/connectivity/connectivity_utils.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/retry_snackbar.dart';
import '../../data/driver_map_repository.dart';

/// "Map" bottom-navigation tab (C-11): a discovery map showing anonymous
/// nearby online drivers (coordinates + distance only, no driver identity).
///
/// The list is refreshed on open and then every 15s from
/// `GET /drivers/nearby` (Redis GEO index). Network failures offer a retry and
/// offline drops are surfaced via the shared retry snackbar.
class MapScreen extends ConsumerStatefulWidget {
  const MapScreen({super.key});

  @override
  ConsumerState<MapScreen> createState() => _MapScreenState();
}

class _MapScreenState extends ConsumerState<MapScreen> {
  static const LatLng _defaultCenter = LatLng(9.03, 38.74);
  static const Duration _pollInterval = Duration(seconds: 15);
  static const double _initialZoom = 14;
  static const double _maxFitZoom = 16;

  final MapController _mapController = MapController();
  LatLng? _userPosition;
  List<NearbyDriverMarker> _markers = const <NearbyDriverMarker>[];
  bool _locationDenied = false;
  bool _isLoading = true;
  bool _initialLoadFailed = false;
  bool _hasLoadedOnce = false;
  bool _hasFittedOnce = false;
  bool _isFetching = false;
  Timer? _pollTimer;

  @override
  void initState() {
    super.initState();
    _loadUserPosition();
    _pollTimer = Timer.periodic(_pollInterval, (_) => _fetchNearbyDrivers());
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    super.dispose();
  }

  Future<void> _loadUserPosition() async {
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        if (mounted) setState(() => _locationDenied = true);
        await _fetchNearbyDrivers();
        return;
      }

      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }

      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        if (mounted) setState(() => _locationDenied = true);
        await _fetchNearbyDrivers();
        return;
      }

      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
        ),
      );

      if (!mounted) return;
      setState(() {
        _userPosition = LatLng(position.latitude, position.longitude);
      });
      _mapController.move(_userPosition!, _initialZoom);
      await _fetchNearbyDrivers();
    } catch (e) {
      if (kDebugMode) debugPrint('MapScreen._loadUserPosition failed: $e');
      await _fetchNearbyDrivers();
    }
  }

  Future<void> _fetchNearbyDrivers() async {
    if (_isFetching) return;
    if (!isOnlineSync(ref)) {
      if (!mounted) return;
      if (_hasLoadedOnce) {
        showRetrySnackBar(
          context,
          message: context.tr('common.offline'),
          onRetry: _fetchNearbyDrivers,
        );
      } else {
        // First load while offline: fail fast with the retry card instead of
        // leaving an infinite spinner until the 15s poll happens to succeed.
        setState(() {
          _isLoading = false;
          _initialLoadFailed = true;
        });
      }
      return;
    }

    _isFetching = true;
    try {
      final repo = ref.read(driverMapRepositoryProvider);
      final center = _userPosition ?? _defaultCenter;
      final result = await repo.getNearbyDrivers(
        latitude: center.latitude,
        longitude: center.longitude,
      );
      if (!mounted) return;
      setState(() {
        _markers = result;
        _isLoading = false;
        _initialLoadFailed = false;
        _hasLoadedOnce = true;
      });
      if (!_hasFittedOnce && result.isNotEmpty) {
        _hasFittedOnce = true;
        _fitToDrivers();
      }
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'MapScreen._fetchNearbyDrivers');
      if (!mounted) return;
      if (!_hasLoadedOnce) {
        setState(() {
          _isLoading = false;
          _initialLoadFailed = true;
        });
      }
      final isNetwork = NetworkErrorMapper.isNetworkFailure(e);
      showRetrySnackBar(
        context,
        message: NetworkErrorMapper.localize(
          e,
          tr: context.tr,
          fallbackKey: 'error.networkConnection',
        ),
        onRetry: isNetwork ? _fetchNearbyDrivers : null,
      );
    } finally {
      _isFetching = false;
    }
  }

  void _recenter() {
    final center = _userPosition ?? _defaultCenter;
    _mapController.move(center, _initialZoom);
  }

  void _fitToDrivers() {
    final points = <LatLng>[
      ?_userPosition,
      for (final driver in _markers) driver.location,
    ];
    if (points.isEmpty) return;
    final bounds = LatLngBounds.fromPoints(points);
    _mapController.fitCamera(
      CameraFit.bounds(
        bounds: bounds,
        maxZoom: _maxFitZoom,
        padding: const EdgeInsets.fromLTRB(64, 72, 64, 128),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            const BrandedHeader(
              child: PageHeader(titleKey: 'map.title', showBack: false),
            ),
            Expanded(
              child: Stack(
                children: [
                  Positioned.fill(child: _buildMap(appColors)),
                  if (_locationDenied) _buildLocationBanner(appColors),
                  if (_isLoading && !_hasLoadedOnce)
                    const Center(child: CircularProgressIndicator()),
                  if (_initialLoadFailed && !_isLoading)
                    _buildInitialError(appColors),
                  if (_hasLoadedOnce) _buildDriverCountChip(appColors),
                  Positioned(
                    left: 16,
                    bottom: 24,
                    child: FloatingActionButton.small(
                      heroTag: 'map_recenter',
                      backgroundColor: appColors.surface,
                      foregroundColor: appColors.primaryAction,
                      onPressed: _recenter,
                      child: const Icon(Icons.my_location),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDriverMarker(NearbyDriverMarker driver, AppSemanticColors appColors) {
    return SizedBox(
      width: 42,
      height: 42,
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          Container(
            width: 42,
            height: 42,
            decoration: BoxDecoration(
              color: appColors.surface,
              shape: BoxShape.circle,
              border: Border.all(color: appColors.accent, width: 2),
              boxShadow: const [
                BoxShadow(color: Colors.black26, blurRadius: 6),
              ],
            ),
            child: Icon(
              Icons.local_shipping,
              color: appColors.accent,
              size: 22,
            ),
          ),
          Positioned(
            left: -24,
            right: -24,
            top: 46,
            child: IgnorePointer(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: appColors.surface.withValues(alpha: 0.95),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(
                    color: appColors.accent.withValues(alpha: 0.4),
                    width: 1,
                  ),
                ),
                child: Text(
                  '${driver.distanceKm.toStringAsFixed(1)} km',
                  textAlign: TextAlign.center,
                  maxLines: 1,
                  style: TextStyle(
                    color: appColors.primaryText,
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildMap(AppSemanticColors appColors) {
    final center = _userPosition ?? _defaultCenter;
    return FlutterMap(
      mapController: _mapController,
      options: MapOptions(initialCenter: center, initialZoom: _initialZoom),
      children: [
        TileLayer(
          urlTemplate: gebetamapTileUrl,
          userAgentPackageName: 'com.example.yene_chinet',
        ),
        MarkerLayer(
          markers: [
            for (final driver in _markers)
              Marker(
                point: driver.location,
                width: 42,
                height: 42,
                child: _buildDriverMarker(driver, appColors),
              ),
            if (_userPosition != null)
              Marker(
                point: _userPosition!,
                width: 44,
                height: 44,
                child: Container(
                  decoration: BoxDecoration(
                    color: appColors.primaryAction.withValues(alpha: 0.16),
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: appColors.primaryAction,
                      width: 2,
                    ),
                  ),
                  child: Icon(
                    Icons.my_location,
                    color: appColors.primaryAction,
                    size: 22,
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }

  Widget _buildLocationBanner(AppSemanticColors appColors) {
    return Positioned(
      top: 12,
      left: 16,
      right: 16,
      child: Material(
        color: appColors.surface.withValues(alpha: 0.95),
        borderRadius: BorderRadius.circular(10),
        elevation: 2,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: Row(
            children: [
              Icon(Icons.location_off, color: appColors.danger, size: 20),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  context.tr('map.locationDisabled'),
                  style: TextStyle(color: appColors.primaryText, fontSize: 13),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildInitialError(AppSemanticColors appColors) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.wifi_off, color: appColors.danger, size: 42),
            const SizedBox(height: 12),
            Text(
              context.tr('map.loadFailed'),
              textAlign: TextAlign.center,
              style: TextStyle(color: appColors.primaryText, fontSize: 15),
            ),
            const SizedBox(height: 16),
            FilledButton.icon(
              onPressed: _fetchNearbyDrivers,
              icon: const Icon(Icons.refresh),
              label: Text(context.tr('general.retry')),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDriverCountChip(AppSemanticColors appColors) {
    return Positioned(
      top: 12,
      left: 16,
      right: 16,
      child: IgnorePointer(
        child: Align(
          alignment: Alignment.topCenter,
          child: Material(
            color: appColors.surface.withValues(alpha: 0.95),
            borderRadius: BorderRadius.circular(20),
            elevation: 2,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(Icons.local_shipping, color: appColors.accent, size: 18),
                  const SizedBox(width: 8),
                  Text(
                    context
                        .tr('map.driversNearby')
                        .replaceFirst('{count}', '${_markers.length}'),
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
