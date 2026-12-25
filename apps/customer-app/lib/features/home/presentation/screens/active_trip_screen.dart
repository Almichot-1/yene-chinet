import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../providers/driver_location_provider.dart';
import '../../../../providers/trip_status_provider.dart';
import '../../../../core/api_client.dart';
import '../../../../core/config.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/brand_colors.dart';
import '../../../../core/utils.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/connectivity/connectivity_utils.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/retry_snackbar.dart';
import '../../models/shipment.dart';
import '../../data/shipment_repository.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../disputes/presentation/screens/dispute_page.dart';
import 'pdf_viewer_screen.dart';

class ActiveTripScreen extends ConsumerStatefulWidget {
  final Shipment shipment;
  final int initialTabIndex;

  const ActiveTripScreen({
    super.key,
    required this.shipment,
    this.initialTabIndex = 0,
  });

  @override
  ConsumerState<ActiveTripScreen> createState() => _ActiveTripScreenState();
}

class _ActiveTripScreenState extends ConsumerState<ActiveTripScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;
  late Shipment _shipment;
  Timer? _refreshTimer;
  Timer? _driverLocationPollTimer;
  bool _isRefreshing = false;
  bool _isLoading = false;
  bool _isSubmitting = false;
  bool _isPollingDriverLocation = false;
  String? _listeningTripRoomId;

  final MapController _mapController = MapController();
  List<LatLng> _routePoints = [];
  int? _etaMinutes;
  LatLng? _customerPosition;
  Timer? _routeDebounce;

  @override
  void initState() {
    super.initState();
    _shipment = widget.shipment;
    _tabController = TabController(
      length: 4,
      vsync: this,
      initialIndex: widget.initialTabIndex,
    );
    if (_shipment.origin.isEmpty && _shipment.driverName.isEmpty) {
      _isLoading = true;
      _refreshShipment();
    }
    _refreshTimer = Timer.periodic(
      const Duration(seconds: 30),
      (_) => _refreshShipment(),
    );
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _syncTripRoomListeners();
      _loadCustomerPosition();
      _fetchRoute();
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    _driverLocationPollTimer?.cancel();
    _routeDebounce?.cancel();
    _tabController.dispose();
    ref.read(driverLocationProvider.notifier).stopListening();
    ref.read(tripStatusProvider.notifier).stopListening();
    super.dispose();
  }

  String? get _currentTripRoomId {
    final tripId = _shipment.tripId?.trim();
    if (tripId != null && tripId.isNotEmpty) return tripId;

    final shipmentId = _shipment.id.trim();
    return shipmentId.isEmpty ? null : shipmentId;
  }

  void _syncTripRoomListeners() {
    final roomId = _currentTripRoomId;
    if (roomId == null || roomId == _listeningTripRoomId) return;

    if (_listeningTripRoomId != null) {
      ref.read(driverLocationProvider.notifier).stopListening();
      ref.read(tripStatusProvider.notifier).stopListening();
      _driverLocationPollTimer?.cancel();
    }

    _listeningTripRoomId = roomId;
    if (kDebugMode) {
      debugPrint('ActiveTripScreen following order:${_shipment.id} (trip $roomId)');
    }
    // Trip events arrive on the order room (design 5.2): follow by order id.
    final orderId = _shipment.id.trim();
    ref.read(driverLocationProvider.notifier).startListening(roomId, orderId: orderId);
    ref.read(tripStatusProvider.notifier).startListening(roomId, orderId: orderId);
    _startDriverLocationPolling(roomId);
  }

  void _startDriverLocationPolling(String tripId) {
    _driverLocationPollTimer?.cancel();
    _pollDriverLocation(tripId);
    _driverLocationPollTimer = Timer.periodic(
      const Duration(seconds: 5),
      (_) => _pollDriverLocation(tripId),
    );
  }

  Future<void> _pollDriverLocation(String tripId) async {
    if (_isPollingDriverLocation) return;
    _isPollingDriverLocation = true;
    try {
      final response = await ref
          .read(apiClientProvider)
          .get<Map<String, dynamic>>('/trips/$tripId/location');
      final data = response.data;
      if (data != null && mounted) {
        ref.read(driverLocationProvider.notifier).updateFromPayload(data);
      }
    } catch (e) {
      if (kDebugMode) {
        debugPrint('ActiveTripScreen._pollDriverLocation error: $e');
      }
    } finally {
      _isPollingDriverLocation = false;
    }
  }

  Future<void> _loadCustomerPosition() async {
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        if (kDebugMode) {
          debugPrint('ActiveTripScreen customer location skipped: service off');
        }
        return;
      }

      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }

      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        if (kDebugMode) {
          debugPrint(
            'ActiveTripScreen customer location skipped: permission=$permission',
          );
        }
        return;
      }

      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
        ),
      );

      if (!mounted) return;
      setState(() {
        _customerPosition = LatLng(position.latitude, position.longitude);
      });
    } catch (e) {
      if (kDebugMode) {
        debugPrint('ActiveTripScreen._loadCustomerPosition failed: $e');
      }
    }
  }

  Future<void> _refreshShipment({bool isUserInitiated = false}) async {
    if (_isRefreshing && !isUserInitiated) return;
    _isRefreshing = true;
    try {
      final authNotifier = ref.read(authProvider.notifier);
      final token = await authNotifier.getValidAccessToken();
      if (token == null) {
        _isRefreshing = false;
        return;
      }
      final repository = ref.read(shipmentRepositoryProvider);
      final updated = await repository.getShipmentDetail(
        accessToken: token,
        shipmentId: _shipment.id,
      );
      if (updated != null && mounted) {
        setState(() {
          _shipment = updated;
          _isLoading = false;
        });
        _syncTripRoomListeners();
        _fetchRoute();
      } else if (mounted) {
        setState(() => _isLoading = false);
      }
    } catch (e) {
      if (kDebugMode) {
        debugPrint('ActiveTripScreen._refreshShipment failed: $e');
      }
    } finally {
      _isRefreshing = false;
    }
  }

  Future<void> _fetchRoute() async {
    if (!mounted) return;
    final driverPos = ref.read(driverLocationProvider);
    final originLat = driverPos?.latitude ?? _shipment.pickupLat;
    final originLng = driverPos?.longitude ?? _shipment.pickupLng;
    final destLat = _shipment.destinationLat;
    final destLng = _shipment.destinationLng;
    if (originLat == null ||
        originLng == null ||
        destLat == null ||
        destLng == null) {
      return;
    }
    try {
      if (!mounted) return;

      final response = await ref
          .read(apiClientProvider)
          .get<Map<String, dynamic>>(
            '/trips/${_shipment.tripId ?? _shipment.id}/route',
            queryParameters: {
              'originLat': originLat.toString(),
              'originLng': originLng.toString(),
            },
          );

      final data = response.data;
      final polylineRaw = data?['polyline'] as List?;
      if (polylineRaw == null || polylineRaw.isEmpty) return;

      if (!mounted) return;
      setState(() {
        _routePoints = polylineRaw.map((p) {
          final c = p as List;
          return LatLng((c[0] as num).toDouble(), (c[1] as num).toDouble());
        }).toList();
        _etaMinutes = (data?['durationMin'] as num?)?.toInt();
      });
    } catch (e) {
      if (kDebugMode) debugPrint('ActiveTripScreen._fetchRoute error: $e');
    }
  }

  void _scheduleRouteFetch() {
    _routeDebounce?.cancel();
    _routeDebounce = Timer(const Duration(seconds: 3), () {
      if (!mounted) return;
      _fetchRoute();
    });
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;
    final shipment = _shipment;

    ref.listen(driverLocationProvider, (prev, driverPos) {
      if (driverPos != null && mounted) {
        if (prev == null) {
          _mapController.move(driverPos, 14.0);
        }
        _scheduleRouteFetch();
      }
    });

    ref.listen(tripStatusProvider, (prev, update) {
      final roomId = _currentTripRoomId;
      if (update != null && update.tripId == roomId && mounted) {
        _refreshShipment();
      }
    });

    if (_isLoading) {
      return Scaffold(
        backgroundColor: appColors.pageBackground,
        body: Center(
          child: CircularProgressIndicator(color: appColors.primaryAction),
        ),
      );
    }

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: appColors.pageBackground,
        body: SafeArea(
          top: false,
          child: Column(
            children: [
              BrandedHeader(
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 4,
                  ),
                  decoration: const BoxDecoration(
                    color: BrandColors.darkBlue,
                    boxShadow: [
                      BoxShadow(
                        color: Color.fromRGBO(0, 0, 0, 0.12),
                        blurRadius: 16,
                        offset: Offset(0, 6),
                      ),
                    ],
                  ),
                  child: Column(
                    children: [
                      Row(
                        children: [
                          IconButton(
                            onPressed: () => Navigator.maybePop(context),
                            tooltip: MaterialLocalizations.of(
                              context,
                            ).backButtonTooltip,
                            icon: Icon(
                              Icons.arrow_back,
                              color: BrandColors.orange,
                            ),
                          ),
                          Expanded(
                            child: Text(
                              context.tr('trip.tracking.activeTrip'),
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 18,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          const SizedBox(width: 48),
                        ],
                      ),
                      TabBar(
                        controller: _tabController,
                        indicatorColor: BrandColors.orange,
                        labelColor: Colors.white,
                        unselectedLabelColor: Colors.white70,
                        labelStyle: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                        ),
                        tabs: [
                          Tab(
                            icon: const Icon(Icons.article_outlined),
                            text: context.tr('trip.tracking.details'),
                          ),
                          Tab(
                            icon: const Icon(Icons.pending_actions_outlined),
                            text: context.tr('trip.tracking.status'),
                          ),
                          Tab(
                            icon: const Icon(Icons.map_outlined),
                            text: context.tr('trip.tracking.map'),
                          ),
                          Tab(
                            icon: const Icon(Icons.verified_outlined),
                            text: context.tr('trip.tracking.proof'),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
              Expanded(
                child: TabBarView(
                  controller: _tabController,
                  children: [
                    _buildDetailsTab(appColors, shipment),
                    _buildStatusTab(appColors, shipment),
                    _buildMapTab(appColors, shipment),
                    _buildProofTab(appColors, shipment),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  // ── Tab 3: Map ────────────────────────────────────────────────────────────

  Widget _buildMapTab(AppSemanticColors appColors, Shipment shipment) {
    final driverPos = ref.watch(driverLocationProvider);
    final pickupPos = shipment.pickupLat != null && shipment.pickupLng != null
        ? LatLng(shipment.pickupLat!, shipment.pickupLng!)
        : null;
    final isDelivered = shipment.isDelivered;
    final isCompletelyDone = shipment.isCompleted;
    final hasPickup =
        shipment.pickupConfirmedAt != null ||
        shipment.isInTransit ||
        isDelivered ||
        isCompletelyDone;
    final defaultCenter =
        driverPos ??
        _customerPosition ??
        pickupPos ??
        const LatLng(9.03, 38.74);

    return Stack(
      children: [
        FlutterMap(
          mapController: _mapController,
          options: MapOptions(initialCenter: defaultCenter, initialZoom: 14.0),
          children: [
            TileLayer(
              urlTemplate: gebetamapTileUrl,
              userAgentPackageName: 'com.example.yene_chinet',
            ),
            PolylineLayer(
              polylines: [
                if (_routePoints.isNotEmpty)
                  Polyline(
                    points: _routePoints,
                    color: appColors.primaryAction,
                    strokeWidth: 5,
                  )
                else
                  Polyline(
                    points: <LatLng>[
                      ?driverPos,
                      if (shipment.pickupLat != null &&
                          shipment.pickupLng != null)
                        LatLng(shipment.pickupLat!, shipment.pickupLng!),
                      if (shipment.destinationLat != null &&
                          shipment.destinationLng != null)
                        LatLng(
                          shipment.destinationLat!,
                          shipment.destinationLng!,
                        ),
                    ],
                    color: appColors.primaryAction.withValues(alpha: 0.4),
                    strokeWidth: 3,
                  ),
              ],
            ),
            MarkerLayer(
              markers: [
                if (shipment.pickupLat != null && shipment.pickupLng != null)
                  Marker(
                    point: LatLng(shipment.pickupLat!, shipment.pickupLng!),
                    width: 40,
                    height: 40,
                    child: Icon(
                      Icons.location_on_rounded,
                      color: appColors.danger,
                      size: 40,
                    ),
                  ),
                if (shipment.destinationLat != null &&
                    shipment.destinationLng != null)
                  Marker(
                    point: LatLng(
                      shipment.destinationLat!,
                      shipment.destinationLng!,
                    ),
                    width: 40,
                    height: 40,
                    child: Icon(
                      Icons.flag_rounded,
                      color: appColors.success,
                      size: 40,
                    ),
                  ),
                if (driverPos != null)
                  Marker(
                    point: driverPos,
                    width: 50,
                    height: 50,
                    child: Container(
                      decoration: BoxDecoration(
                        color: appColors.surface,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: appColors.primaryAction,
                          width: 2,
                        ),
                        boxShadow: const [
                          BoxShadow(color: Colors.black26, blurRadius: 6),
                        ],
                      ),
                      child: Icon(
                        Icons.local_shipping,
                        color: appColors.accent,
                        size: 24,
                      ),
                    ),
                  ),
                if (_customerPosition != null)
                  Marker(
                    point: _customerPosition!,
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
        ),
        if (driverPos == null)
          Positioned(
            top: 16,
            left: 16,
            right: 16,
            child: Material(
              elevation: 2,
              borderRadius: BorderRadius.circular(12),
              color: appColors.surface,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 10,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: appColors.primaryAction,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Text(
                      context.tr('trip.tracking.waitingDriverLocation'),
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
        Positioned(
          left: 16,
          bottom: 240,
          child: FloatingActionButton(
            heroTag: 'btnCustomerPos',
            mini: true,
            tooltip: context.tr('trip.map.customerPosition'),
            backgroundColor: appColors.surface,
            child: Icon(Icons.my_location, color: appColors.primaryAction),
            onPressed: () {
              if (pickupPos != null) {
                _mapController.move(pickupPos, 14.0);
              } else if (_customerPosition != null) {
                _mapController.move(_customerPosition!, 14.0);
              }
            },
          ),
        ),
        Positioned(
          right: 16,
          bottom: 240,
          child: FloatingActionButton(
            heroTag: 'btnDriverPos',
            mini: true,
            tooltip: context.tr('trip.map.driverPosition'),
            backgroundColor: appColors.surface,
            child: Icon(Icons.local_shipping, color: appColors.accent),
            onPressed: () {
              if (driverPos != null) {
                _mapController.move(driverPos, 15.0);
              }
            },
          ),
        ),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: Container(
            decoration: BoxDecoration(
              color: appColors.surface,
              borderRadius: const BorderRadius.vertical(
                top: Radius.circular(32),
              ),
              boxShadow: const [
                BoxShadow(
                  color: Color.fromRGBO(0, 0, 0, 0.08),
                  blurRadius: 24,
                  offset: Offset(0, -10),
                ),
              ],
            ),
            padding: const EdgeInsets.fromLTRB(20, 18, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    const _LiveDot(),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        '${shipment.origin} → ${shipment.destination}',
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: appColors.secondaryText,
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Flexible(
                      child: Text(
                        context.tr('trip.tracking.estimatedArrival'),
                        style: TextStyle(
                          color: appColors.secondaryText,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 1.2,
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Text(
                      _etaMinutes != null
                          ? '$_etaMinutes min'
                          : context.tr('trip.tracking.estimating'),
                      textAlign: TextAlign.right,
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 26,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Icon(Icons.circle, color: appColors.accent, size: 10),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        hasPickup
                            ? '${context.tr('trip.tracking.headingToDropoff')} → ${shipment.destination}'
                            : '${context.tr('trip.tracking.headingToPickup')} → ${shipment.origin}',
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: appColors.primaryAction,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  // ── Tab 1: Details ────────────────────────────────────────────────────────

  Widget _buildDetailsTab(AppSemanticColors appColors, Shipment shipment) {
    return RefreshIndicator(
      onRefresh: () => _refreshShipment(isUserInitiated: true),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: appColors.surface,
                borderRadius: BorderRadius.circular(24),
                boxShadow: const [
                  BoxShadow(
                    color: Color.fromRGBO(0, 0, 0, 0.05),
                    blurRadius: 18,
                    offset: Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        Icons.route_outlined,
                        color: appColors.accent,
                        size: 20,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        context.tr('trip.tracking.route'),
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Icon(
                        Icons.radio_button_checked,
                        size: 14,
                        color: appColors.accent,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        context.tr('price.estimate.pickup'),
                        style: TextStyle(
                          color: appColors.accent,
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    shipment.origin,
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Icon(
                        Icons.location_on,
                        size: 14,
                        color: appColors.danger,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        context.tr('price.estimate.dropoff'),
                        style: TextStyle(
                          color: appColors.accent,
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    shipment.destination,
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: appColors.surface,
                borderRadius: BorderRadius.circular(24),
                boxShadow: const [
                  BoxShadow(
                    color: Color.fromRGBO(0, 0, 0, 0.05),
                    blurRadius: 18,
                    offset: Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        Icons.inventory_2_outlined,
                        color: appColors.accent,
                        size: 20,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        context.tr('trip.tracking.cargo'),
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  _detailRow(
                    appColors,
                    context.tr('shipments.fields.cargoType'),
                    shipment.cargoType ?? '-',
                  ),
                  const SizedBox(height: 10),
                  _detailRow(
                    appColors,
                    context.tr('shipments.fields.notes'),
                    shipment.loadDescription ?? '-',
                  ),
                  const SizedBox(height: 10),
                  _detailRow(
                    appColors,
                    context.tr('shipments.fields.weight'),
                    shipment.weight ?? '-',
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: appColors.surface,
                borderRadius: BorderRadius.circular(24),
                boxShadow: const [
                  BoxShadow(
                    color: Color.fromRGBO(0, 0, 0, 0.05),
                    blurRadius: 18,
                    offset: Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(
                        Icons.payments_outlined,
                        color: appColors.accent,
                        size: 20,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        context.tr('trip.tracking.payment'),
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  _detailRow(
                    appColors,
                    context.tr('shipments.fields.fee'),
                    shipment.amount,
                  ),
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    decoration: BoxDecoration(
                      color: appColors.accent.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: appColors.accent.withValues(alpha: 0.3),
                      ),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.shield_outlined,
                          size: 16,
                          color: appColors.accent,
                        ),
                        const SizedBox(width: 8),
                        Text(
                          context
                              .tr('trip.tracking.escrowHeldBadge')
                              .replaceFirst('{amount}', shipment.amount),
                          style: TextStyle(
                            color: appColors.accent,
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: appColors.surface,
                borderRadius: BorderRadius.circular(24),
                boxShadow: const [
                  BoxShadow(
                    color: Color.fromRGBO(0, 0, 0, 0.05),
                    blurRadius: 18,
                    offset: Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      CircleAvatar(
                        radius: 18,
                        backgroundColor: appColors.accent.withValues(
                          alpha: 0.15,
                        ),
                        child: Text(
                          shipment.driverName.isNotEmpty
                              ? shipment.driverName[0].toUpperCase()
                              : 'D',
                          style: TextStyle(
                            color: appColors.accent,
                            fontWeight: FontWeight.w700,
                            fontSize: 16,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Text(
                        context.tr('trip.tracking.driver'),
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Icon(Icons.star, color: Colors.amber, size: 18),
                      const SizedBox(width: 4),
                      Text(
                        shipment.driverRating.toStringAsFixed(1),
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontWeight: FontWeight.w600,
                          fontSize: 14,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  _detailRow(
                    appColors,
                    context.tr('trip.tracking.driverName'),
                    shipment.driverName,
                  ),
                  const SizedBox(height: 10),
                  _detailRow(
                    appColors,
                    context.tr('trip.tracking.driverPhone'),
                    shipment.driverPhone ?? 'N/A',
                  ),
                  const SizedBox(height: 10),
                  _detailRow(
                    appColors,
                    context.tr('trip.tracking.truckType'),
                    shipment.vehicleBrand != null ||
                            shipment.vehicleModel != null
                        ? '${shipment.vehicleBrand ?? ''} ${shipment.vehicleModel ?? ''} (${shipment.localizedTruckType(context)})'
                              .trim()
                        : shipment.localizedTruckType(context),
                  ),
                  if (shipment.vehiclePlateNumber != null) ...[
                    const SizedBox(height: 10),
                    _detailRow(
                      appColors,
                      context.tr('trip.tracking.plateNumber'),
                      shipment.vehiclePlateNumber!,
                    ),
                  ],
                  const SizedBox(height: 18),
                  Center(
                    child: OutlinedButton.icon(
                      onPressed: () async {
                        final phone = shipment.driverPhone ?? '';
                        if (phone.isNotEmpty && phone != 'N/A') {
                          final uri = Uri(scheme: 'tel', path: phone);
                          if (await canLaunchUrl(uri)) {
                            await launchUrl(uri);
                          } else {
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(
                                    context.tr('trip.tracking.phoneOpenFailed'),
                                  ),
                                ),
                              );
                            }
                          }
                        } else {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                context.tr('trip.tracking.phoneUnavailable'),
                              ),
                            ),
                          );
                        }
                      },
                      icon: Icon(Icons.phone, color: Colors.green, size: 20),
                      label: Text(
                        context.tr('trip.tracking.callDriver'),
                        style: const TextStyle(
                          color: Colors.green,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      style: OutlinedButton.styleFrom(
                        side: const BorderSide(color: Colors.green, width: 1.5),
                        minimumSize: const Size(0, 48),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(14),
                        ),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 20,
                          vertical: 4,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
          ],
        ),
      ),
    );
  }

  Widget _detailRow(AppSemanticColors appColors, String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: TextStyle(
            color: appColors.secondaryText,
            fontSize: 13,
            fontWeight: FontWeight.w600,
          ),
        ),
        Flexible(
          child: Text(
            value,
            style: TextStyle(
              color: appColors.primaryText,
              fontSize: 14,
              fontWeight: FontWeight.w700,
            ),
            textAlign: TextAlign.right,
          ),
        ),
      ],
    );
  }

  // ── Tab 2: Status ─────────────────────────────────────────────────────────

  Widget _buildStatusTab(AppSemanticColors appColors, Shipment shipment) {
    final isCompletelyDone = shipment.isCompleted;
    final shipmentStatus = Shipment.normalizeStatus(shipment.status);

    return RefreshIndicator(
      onRefresh: () => _refreshShipment(isUserInitiated: true),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: appColors.surface,
                borderRadius: BorderRadius.circular(24),
                boxShadow: const [
                  BoxShadow(
                    color: Color.fromRGBO(0, 0, 0, 0.06),
                    blurRadius: 20,
                    offset: Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.tr('trip.tracking.timeline'),
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 20),
                  _buildTimelineStep(
                    appColors: appColors,
                    icon: Icons.check_circle,
                    title: context.tr('trip.tracking.requestSubmitted'),
                    subtitle: shipment.dateLabel,
                    isComplete:
                        _stepperStateFor(shipmentStatus, 0) ==
                        _StepperState.complete,
                    isCurrent:
                        _stepperStateFor(shipmentStatus, 0) ==
                        _StepperState.current,
                    inProgress:
                        _stepperStateFor(shipmentStatus, 0) ==
                        _StepperState.inProgress,
                  ),
                  _buildTimelineConnector(
                    appColors,
                    isActive:
                        _stepperStateFor(shipmentStatus, 0) ==
                        _StepperState.complete,
                  ),
                  _buildTimelineStep(
                    appColors: appColors,
                    icon:
                        _stepperStateFor(shipmentStatus, 1) ==
                            _StepperState.inactive
                        ? Icons.radio_button_off
                        : Icons.check_circle,
                    title: context.tr('trip.tracking.driverAssigned'),
                    subtitle:
                        _stepperStateFor(shipmentStatus, 1) ==
                            _StepperState.complete
                        ? context.tr('trip.tracking.driverAssigned')
                        : context.tr('shipments.status.pending'),
                    isComplete:
                        _stepperStateFor(shipmentStatus, 1) ==
                        _StepperState.complete,
                    isCurrent:
                        _stepperStateFor(shipmentStatus, 1) ==
                        _StepperState.current,
                    inProgress:
                        _stepperStateFor(shipmentStatus, 1) ==
                        _StepperState.inProgress,
                  ),
                  _buildTimelineConnector(
                    appColors,
                    isActive:
                        _stepperStateFor(shipmentStatus, 1) ==
                        _StepperState.complete,
                  ),
                  _buildTimelineStep(
                    appColors: appColors,
                    icon:
                        _stepperStateFor(shipmentStatus, 2) ==
                            _StepperState.complete
                        ? Icons.check_circle
                        : (_stepperStateFor(shipmentStatus, 2) ==
                                  _StepperState.inactive
                              ? Icons.radio_button_off
                              : Icons.local_shipping_rounded),
                    title: context.tr('trip.tracking.inTransit'),
                    subtitle:
                        _stepperStateFor(shipmentStatus, 2) ==
                            _StepperState.complete
                        ? formatProofDate(
                            shipment.deliveryConfirmedAt ?? DateTime.now(),
                          )
                        : context.tr('shipments.status.pending'),
                    isComplete:
                        _stepperStateFor(shipmentStatus, 2) ==
                        _StepperState.complete,
                    isCurrent:
                        _stepperStateFor(shipmentStatus, 2) ==
                        _StepperState.current,
                    inProgress:
                        _stepperStateFor(shipmentStatus, 2) ==
                        _StepperState.inProgress,
                  ),
                  _buildTimelineConnector(
                    appColors,
                    isActive:
                        _stepperStateFor(shipmentStatus, 2) ==
                        _StepperState.complete,
                  ),
                  _buildTimelineStep(
                    appColors: appColors,
                    icon:
                        _stepperStateFor(shipmentStatus, 3) ==
                            _StepperState.complete
                        ? Icons.check_circle
                        : Icons.radio_button_off,
                    title: context.tr('trip.tracking.delivered'),
                    subtitle:
                        _stepperStateFor(shipmentStatus, 3) ==
                            _StepperState.complete
                        ? formatProofDate(
                            shipment.deliveryConfirmedAt ?? DateTime.now(),
                          )
                        : context.tr('shipments.status.pending'),
                    isComplete:
                        _stepperStateFor(shipmentStatus, 3) ==
                        _StepperState.complete,
                    isCurrent:
                        _stepperStateFor(shipmentStatus, 3) ==
                        _StepperState.current,
                    inProgress:
                        _stepperStateFor(shipmentStatus, 3) ==
                        _StepperState.inProgress,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: isCompletelyDone
                    ? appColors.success.withValues(alpha: 0.08)
                    : appColors.accent.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: isCompletelyDone
                      ? appColors.success.withValues(alpha: 0.3)
                      : appColors.accent.withValues(alpha: 0.3),
                ),
              ),
              child: Row(
                children: [
                  Icon(
                    isCompletelyDone
                        ? Icons.check_circle
                        : Icons.shield_outlined,
                    color: isCompletelyDone
                        ? appColors.success
                        : appColors.accent,
                    size: 22,
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      isCompletelyDone
                          ? context.tr('trip.tracking.escrowReleasedBadge')
                          : context
                                .tr('trip.tracking.escrowHeldBadge')
                                .replaceFirst('{amount}', shipment.amount),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
          ],
        ),
      ),
    );
  }

  Widget _buildTimelineStep({
    required AppSemanticColors appColors,
    required IconData icon,
    required String title,
    required String subtitle,
    bool isComplete = false,
    bool isCurrent = false,
    bool inProgress = false,
  }) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 32,
          height: 32,
          decoration: BoxDecoration(
            color: isComplete
                ? appColors.success.withValues(alpha: 0.12)
                : inProgress
                ? Colors.orange.withValues(alpha: 0.12)
                : isCurrent
                ? appColors.accent.withValues(alpha: 0.12)
                : appColors.surfaceVariant,
            shape: BoxShape.circle,
          ),
          child: Icon(
            icon,
            size: 18,
            color: isComplete
                ? appColors.success
                : inProgress
                ? Colors.orange
                : isCurrent
                ? appColors.accent
                : appColors.secondaryText,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  color: appColors.primaryText,
                  fontSize: 14,
                  fontWeight: (isCurrent || inProgress)
                      ? FontWeight.w800
                      : FontWeight.w700,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                subtitle,
                style: TextStyle(color: appColors.secondaryText, fontSize: 12),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildTimelineConnector(
    AppSemanticColors appColors, {
    bool isActive = false,
  }) {
    return SizedBox(
      height: 32,
      child: Center(
        child: Container(
          width: 2,
          height: 32,
          color: isActive ? appColors.accent : appColors.outline,
        ),
      ),
    );
  }

  // ── Tab 4: Proof ────────────────────────────────────────────────────────────

  Widget _buildProofTab(AppSemanticColors appColors, Shipment shipment) {
    final hasPickup = shipment.pickupConfirmedAt != null;
    final hasDelivery = shipment.deliveryConfirmedAt != null;
    final hasConfirmed = shipment.customerConfirmedAt != null;

    return RefreshIndicator(
      onRefresh: () => _refreshShipment(isUserInitiated: true),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // ── Pickup Proof Section ──
            _buildProofSection(
              appColors: appColors,
              title: context.tr('trip.tracking.pickupPhotos'),
              photos: shipment.pickupPhotoUrls,
              documentUrl: shipment.pickupDocumentUrl,
              confirmedAt: shipment.pickupConfirmedAt,
              confirmedLabel: context.tr('trip.tracking.pickupConfirmedAt'),
              placeholder: context.tr('trip.tracking.awaitingPickup'),
            ),
            const SizedBox(height: 16),

            // ── Delivery Proof Section ──
            _buildProofSection(
              appColors: appColors,
              title: context.tr('trip.tracking.deliveryPhotos'),
              photos: shipment.deliveryPhotoUrls,
              documentUrl: shipment.deliveryDocumentUrl,
              confirmedAt: shipment.deliveryConfirmedAt,
              confirmedLabel: context.tr('trip.tracking.deliveryConfirmedAt'),
              placeholder: context.tr('trip.tracking.awaitingDelivery'),
            ),
            const SizedBox(height: 16),

            // ── Contract PDF Section ──
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: hasConfirmed && shipment.contractPdfUrl != null
                    ? () => _openDocument(shipment.contractPdfUrl!)
                    : null,
                icon: Icon(
                  Icons.description_outlined,
                  color: hasConfirmed && shipment.contractPdfUrl != null
                      ? appColors.primaryAction
                      : appColors.secondaryText,
                ),
                label: Text(
                  context.tr('trip.action.viewContractPdf'),
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: hasConfirmed && shipment.contractPdfUrl != null
                        ? appColors.primaryAction
                        : appColors.secondaryText,
                  ),
                ),
                style: OutlinedButton.styleFrom(
                  side: BorderSide(
                    color: hasConfirmed && shipment.contractPdfUrl != null
                        ? appColors.primaryAction
                        : appColors.secondaryText.withValues(alpha: 0.3),
                  ),
                  minimumSize: const Size(0, 48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),

            // ── Customer Confirmation Section ──
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: appColors.surface,
                borderRadius: BorderRadius.circular(24),
                boxShadow: const [
                  BoxShadow(
                    color: Color.fromRGBO(0, 0, 0, 0.05),
                    blurRadius: 18,
                    offset: Offset(0, 10),
                  ),
                ],
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Icon(
                        hasConfirmed
                            ? Icons.check_circle
                            : Icons.how_to_reg_outlined,
                        color: hasConfirmed
                            ? appColors.success
                            : appColors.accent,
                        size: 20,
                      ),
                      const SizedBox(width: 8),
                      Text(
                        context.tr('trip.tracking.confirmReceipt'),
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (hasConfirmed) ...[
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        color: appColors.success.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                          color: appColors.success.withValues(alpha: 0.3),
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.check_circle,
                            color: appColors.success,
                            size: 22,
                          ),
                          const SizedBox(width: 10),
                          Text(
                            context.tr('trip.tracking.receiptConfirmed'),
                            style: TextStyle(
                              color: appColors.success,
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const Spacer(),
                          Text(
                            formatProofDate(shipment.customerConfirmedAt!),
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ] else if (hasPickup && hasDelivery) ...[
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        onPressed: _isSubmitting
                            ? null
                            : () => _confirmReceipt(),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: appColors.primaryAction,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(vertical: 16),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(16),
                          ),
                        ),
                        icon: _isSubmitting
                            ? const SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  valueColor: AlwaysStoppedAnimation<Color>(
                                    Colors.white,
                                  ),
                                ),
                              )
                            : const Icon(Icons.verified_outlined),
                        label: Text(
                          _isSubmitting
                              ? context.tr('common.loadingDots')
                              : context.tr('trip.tracking.confirmReceipt'),
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 16,
                          ),
                        ),
                      ),
                    ),
                  ] else ...[
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        color: appColors.surfaceVariant,
                        borderRadius: BorderRadius.circular(16),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.access_time,
                            color: appColors.secondaryText,
                            size: 20,
                          ),
                          const SizedBox(width: 10),
                          Text(
                            context.tr('trip.tracking.awaitingDelivery'),
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 20),

            // ── Post-Confirm Actions ──
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: hasConfirmed
                        ? () => Navigator.pushNamed(
                            context,
                            '/rating',
                            arguments: shipment,
                          )
                        : null,
                    icon: Icon(
                      Icons.star_outline,
                      color: hasConfirmed
                          ? appColors.accent
                          : appColors.secondaryText,
                    ),
                    label: Text(
                      context.tr('trip.action.rateUs'),
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: hasConfirmed
                            ? appColors.accent
                            : appColors.secondaryText,
                      ),
                    ),
                    style: OutlinedButton.styleFrom(
                      side: BorderSide(
                        color: hasConfirmed
                            ? appColors.accent
                            : appColors.accent.withValues(alpha: 0.4),
                      ),
                      minimumSize: const Size(0, 48),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () => Navigator.pushNamed(
                      context,
                      DisputePage.routeName,
                      arguments: shipment,
                    ),
                    icon: Icon(Icons.flag_outlined, color: Colors.red),
                    label: Text(
                      context.tr('trip.tracking.reportIssue'),
                      style: const TextStyle(
                        color: Colors.red,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    style: OutlinedButton.styleFrom(
                      side: const BorderSide(color: Colors.red, width: 1.5),
                      minimumSize: const Size(0, 48),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildProofSection({
    required AppSemanticColors appColors,
    required String title,
    required List<String> photos,
    required String? documentUrl,
    required DateTime? confirmedAt,
    required String confirmedLabel,
    required String placeholder,
  }) {
    final hasData = confirmedAt != null;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(24),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.05),
            blurRadius: 18,
            offset: Offset(0, 10),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                hasData ? Icons.check_circle : Icons.schedule_rounded,
                color: hasData ? appColors.success : appColors.secondaryText,
                size: 20,
              ),
              const SizedBox(width: 8),
              Text(
                title,
                style: TextStyle(
                  color: appColors.primaryText,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          if (hasData) ...[
            // Photos
            if (photos.isNotEmpty) ...[
              SizedBox(
                height: 80,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: photos.length,
                  separatorBuilder: (_, _) => const SizedBox(width: 8),
                  itemBuilder: (context, index) {
                    return GestureDetector(
                      onTap: () => _showPhotoViewer(photos[index]),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(12),
                        child: CachedNetworkImage(
                          imageUrl: photos[index],
                          width: 80,
                          height: 80,
                          fit: BoxFit.cover,
                          placeholder: (_, _) => Container(
                            width: 80,
                            height: 80,
                            color: appColors.surfaceVariant,
                            child: Center(
                              child: SizedBox(
                                width: 20,
                                height: 20,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: appColors.secondaryText,
                                ),
                              ),
                            ),
                          ),
                          errorWidget: (_, _, _) => Container(
                            width: 80,
                            height: 80,
                            color: appColors.surfaceVariant,
                            child: Icon(
                              Icons.broken_image_outlined,
                              color: appColors.secondaryText,
                            ),
                          ),
                        ),
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 14),
            ],
            // Document
            if (documentUrl != null) ...[
              OutlinedButton.icon(
                onPressed: () => _openDocument(documentUrl),
                icon: const Icon(Icons.description_outlined, size: 18),
                label: Text(
                  context.tr('trip.tracking.viewDocument'),
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    color: appColors.accent,
                  ),
                ),
                style: OutlinedButton.styleFrom(
                  side: BorderSide(
                    color: appColors.accent.withValues(alpha: 0.4),
                  ),
                  minimumSize: const Size(0, 44),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                ),
              ),
              const SizedBox(height: 10),
            ],
            // Confirmed timestamp
            Row(
              children: [
                Icon(
                  Icons.access_time,
                  size: 14,
                  color: appColors.secondaryText,
                ),
                const SizedBox(width: 6),
                Text(
                  '$confirmedLabel: ${formatProofDate(confirmedAt)}',
                  style: TextStyle(
                    color: appColors.secondaryText,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ] else ...[
            // Placeholder when no data
            Container(
              padding: const EdgeInsets.symmetric(vertical: 24),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Icon(
                    Icons.access_time,
                    size: 16,
                    color: appColors.secondaryText,
                  ),
                  const SizedBox(width: 8),
                  Text(
                    placeholder,
                    style: TextStyle(
                      color: appColors.secondaryText,
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  void _showPhotoViewer(String imageUrl) {
    showDialog(
      context: context,
      builder: (dialogContext) {
        return Dialog(
          backgroundColor: Colors.black,
          insetPadding: EdgeInsets.zero,
          child: Stack(
            children: [
              InteractiveViewer(
                minScale: 0.5,
                maxScale: 4.0,
                child: Center(
                  child: CachedNetworkImage(
                    imageUrl: imageUrl,
                    fit: BoxFit.contain,
                    placeholder: (_, _) => const Center(
                      child: CircularProgressIndicator(
                        valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                      ),
                    ),
                    errorWidget: (context, url, error) => const Center(
                      child: Icon(
                        Icons.broken_image_outlined,
                        color: Colors.white54,
                        size: 48,
                      ),
                    ),
                  ),
                ),
              ),
              Positioned(
                top: 40,
                right: 16,
                child: IconButton(
                  onPressed: () => Navigator.of(dialogContext).pop(),
                  icon: const Icon(Icons.close, color: Colors.white, size: 28),
                ),
              ),
            ],
          ),
        );
      },
    );
  }

  Future<void> _openDocument(String url) async {
    if (url.trim().isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(context.tr('error.invalidUrl'))));
      }
      return;
    }
    try {
      var target = url;
      if (url.startsWith(contractMarkerPrefix)) {
        // Contract PDFs are private: ask order-service for a short-lived
        // signed URL (GET /orders/:id/contract).
        final orderId = url.substring(contractMarkerPrefix.length);
        final signed = await ref
            .read(shipmentRepositoryProvider)
            .getContractUrl(shipmentId: orderId);
        if (signed == null || signed.isEmpty) {
          throw Exception('Contract not ready');
        }
        target = signed;
      }
      final uri = Uri.parse(resolveDocUrl(target));
      if (!mounted) return;
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PdfViewerScreen(
            url: uri.toString(),
            title: context.tr('document.viewTitle'),
          ),
        ),
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('error.cannotOpenDocument'))),
        );
      }
    }
  }

  Future<void> _confirmReceipt() async {
    if (!isOnlineSync(ref)) {
      if (!mounted) return;
      showRetrySnackBar(
        context,
        message: context.tr('common.offline'),
        onRetry: _confirmReceipt,
      );
      return;
    }
    setState(() => _isSubmitting = true);
    try {
      final authNotifier = ref.read(authProvider.notifier);
      final token = await authNotifier.getValidAccessToken();

      final repository = ref.read(shipmentRepositoryProvider);
      final result = await repository.customerConfirmReceipt(
        accessToken: token ?? '',
        shipmentId: _shipment.id,
        status: 'confirmed',
      );

      if (!mounted) return;
      if (result == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('shipment.status.confirmError'))),
        );
        return;
      }

      setState(() => _shipment = result);

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            context
                .tr('trip.tracking.escrowReleased')
                .replaceFirst('{amount}', result.amount),
          ),
          duration: const Duration(seconds: 3),
        ),
      );
      _refreshTimer?.cancel();
      _refreshTimer = null;
    } catch (e) {
      if (!mounted) return;
      final isNetwork = NetworkErrorMapper.isNetworkFailure(e);
      showRetrySnackBar(
        context,
        message:
            '${context.tr('shipment.status.confirmError')}: '
            '${NetworkErrorMapper.localize(e, tr: context.tr)}',
        onRetry: isNetwork ? _confirmReceipt : null,
      );
    } finally {
      if (mounted) {
        setState(() => _isSubmitting = false);
      }
    }
  }
}

enum _StepperState { complete, inProgress, current, inactive }

_StepperState _stepperStateFor(String status, int stepIndex) {
  if (status == 'completed' || status == 'delivered') {
    if (stepIndex <= 3) return _StepperState.complete;
  }

  switch (stepIndex) {
    case 0:
      return _StepperState.complete;
    case 1:
      if (status == 'pending' ||
          status == 'scheduled' ||
          status == 'matching' ||
          status == 'no driver found') {
        return _StepperState.current;
      }
      if (status == 'cancelled') return _StepperState.inactive;
      return _StepperState.complete;
    case 2:
      if (status == 'pending' ||
          status == 'scheduled' ||
          status == 'matching' ||
          status == 'no driver found') {
        return _StepperState.inactive;
      }
      if (status == 'driver assigned') return _StepperState.current;
      // `in transit` only happens after the driver confirms pickup, so the
      // "In transit" step is verified/checked at that point (C-7).
      if (status == 'in transit') return _StepperState.complete;
      return _StepperState.inactive;
    case 3:
      if (status == 'in transit') return _StepperState.current;
      if (status == 'delivered' || status == 'completed') {
        return _StepperState.complete;
      }
      return _StepperState.inactive;
  }
  return _StepperState.inactive;
}

/// Small pulsing orange dot indicating a live/live-updating location.
class _LiveDot extends StatefulWidget {
  const _LiveDot();

  @override
  State<_LiveDot> createState() => _LiveDotState();
}

class _LiveDotState extends State<_LiveDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1200),
  )..repeat(reverse: true);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final reduced = MediaQuery.of(context).disableAnimations;
    final dot = Container(
      width: 10,
      height: 10,
      decoration: BoxDecoration(
        color: BrandColors.orange,
        shape: BoxShape.circle,
      ),
    );
    if (reduced) return dot;

    return ScaleTransition(
      scale: Tween(
        begin: 0.8,
        end: 1.2,
      ).animate(CurvedAnimation(parent: _controller, curve: Curves.easeInOut)),
      child: dot,
    );
  }
}
