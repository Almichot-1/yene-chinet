import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/api_client.dart';
import '../../../../core/app_routes.dart';
import '../../../../core/connectivity/connectivity_provider.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/config.dart';
import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/utils/location_utils.dart';
import '../../../../core/providers/gps_broadcast_provider.dart';
import '../../../../providers/trip_status_provider.dart';
import '../../models/trip.dart';

import '../../providers/trip_provider.dart';
import '../../../../core/localization/app_localizations.dart';

class TrackingScreen extends ConsumerStatefulWidget {
  final String? tripId;

  const TrackingScreen({super.key, this.tripId});

  @override
  ConsumerState<TrackingScreen> createState() => _TrackingScreenState();
}

class _TrackingScreenState extends ConsumerState<TrackingScreen> {
  final MapController _mapController = MapController();
  String? _tripId;
  List<LatLng> _routePoints = [];
  Timer? _routeDebounce;

  @override
  void initState() {
    super.initState();
    // Initialize synchronously from widget constructor so _tripId is
    // available immediately (no frame gap for downstream listeners).
    if (widget.tripId != null && widget.tripId!.isNotEmpty) {
      _tripId = widget.tripId;
    }
    // Defer route-args fallback and provider calls to post-frame callback
    // so ModalRoute.of(context) is available.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final fromArgs =
          (ModalRoute.of(context)?.settings.arguments
                  as Map<String, dynamic>?)?['tripId']
              as String?;
      final resolvedId = _tripId ?? fromArgs;
      if (resolvedId != null && resolvedId.isNotEmpty) {
        _tripId = resolvedId;
        ref.read(gpsBroadcastProvider.notifier).bindTrip(tripId: resolvedId);
        ref.read(gpsBroadcastProvider.notifier).startBroadcast();
        ref.read(activeTripProvider.notifier).loadTrip(resolvedId);
        ref.read(tripStatusProvider.notifier).startListening(resolvedId);
      }
    });
  }

  void _onTripLoaded(Trip trip) {
    if (!mounted) return;
    final driverPos = ref.read(latestGpsPositionProvider);
    final targetPos = driverPos ?? LatLng(trip.pickupLat, trip.pickupLng);
    _mapController.move(targetPos, 15);
    _fetchRoute(targetPos);
  }

  Future<void> _fetchRoute(LatLng origin) async {
    if (!mounted) return;
    if (_tripId == null) return;
    try {
      final api = ref.read(apiClientProvider);
      final response = await api.get<Map<String, dynamic>>(
        '/trips/$_tripId/route',
        queryParameters: {
          'originLat': origin.latitude.toString(),
          'originLng': origin.longitude.toString(),
        },
        fromJsonT: (data) => data,
      );

      if (!mounted) return;
      final body = response.data;
      if (body == null) return;

      final polylineRaw = body['polyline'] as List?;
      if (polylineRaw == null || polylineRaw.isEmpty) return;

      if (!mounted) return;
      setState(() {
        _routePoints = polylineRaw.map((p) {
          final c = p as List;
          return LatLng((c[0] as num).toDouble(), (c[1] as num).toDouble());
        }).toList();
      });
    } catch (e) {
      if (kDebugMode) debugPrint('TrackingScreen._fetchRoute error: $e');
    }
  }

  void _scheduleRouteFetch(LatLng from) {
    _routeDebounce?.cancel();
    _routeDebounce = Timer(const Duration(seconds: 3), () {
      if (!mounted) return;
      _fetchRoute(from);
    });
  }

  @override
  void dispose() {
    _routeDebounce?.cancel();
    ref.read(tripStatusProvider.notifier).stopListening();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final activeTripAsync = ref.watch(activeTripProvider);
    final activeTrip = activeTripAsync.asData?.value;
    final hasError = activeTripAsync is AsyncError;

    final driverPos = ref.watch(latestGpsPositionProvider);

    final pickupPoint = activeTrip != null
        ? LatLng(activeTrip.pickupLat, activeTrip.pickupLng)
        : const LatLng(9.04, 38.73);
    final dropoffPoint = activeTrip != null
        ? LatLng(activeTrip.dropoffLat, activeTrip.dropoffLng)
        : const LatLng(9.02, 38.75);

    ref.listen(activeTripProvider, (prev, next) {
      final trip = next.asData?.value;
      if (trip != null && mounted) {
        ref
            .read(gpsBroadcastProvider.notifier)
            .bindTrip(tripId: trip.id, status: trip.status);
          _onTripLoaded(trip);
      }
    });

    ref.listen(latestGpsPositionProvider, (prev, pos) {
      if (pos != null && mounted) {
        _mapController.move(pos, 15);
        _scheduleRouteFetch(pos);
      }
    });

    ref.listen(tripStatusProvider, (prev, update) {
      if (update != null &&
          _tripId != null &&
          update.tripId == _tripId &&
          mounted) {
        ref.read(activeTripProvider.notifier).loadTrip(_tripId!);
      }
    });

    ref.listen(connectivityProvider, (prev, next) {
      final wasOnline = prev?.value ?? true;
      final isOnline = next.value ?? true;
      if (_tripId != null && !wasOnline && isOnline && mounted) {
        ref.read(gpsBroadcastProvider.notifier).bindTrip(tripId: _tripId!);
        ref.read(gpsBroadcastProvider.notifier).startBroadcast();
        ref.read(activeTripProvider.notifier).loadTrip(_tripId!);
        ref.read(tripStatusProvider.notifier).startListening(_tripId!);
      }
    });

    return Scaffold(
      body: Stack(
        children: [
          // Real Map
          FlutterMap(
            mapController: _mapController,
            options: MapOptions(
              initialCenter: driverPos ?? pickupPoint,
              initialZoom: 15,
            ),
            children: [
              TileLayer(
                urlTemplate: gebetamapTileUrl,
                userAgentPackageName: 'com.example.mobile_driver',
              ),
              PolylineLayer(
                polylines: [
                  if (_routePoints.isNotEmpty)
                    Polyline(
                      points: _routePoints,
                      color: colors.primaryAction,
                      strokeWidth: 5,
                    )
                  else
                    Polyline(
                      points: driverPos != null
                          ? [driverPos, pickupPoint, dropoffPoint]
                          : [pickupPoint, dropoffPoint],
                      color: colors.primaryAction,
                      strokeWidth: 5,
                    ),
                ],
              ),
              MarkerLayer(
                markers: [
                  Marker(
                    point: pickupPoint,
                    width: 40,
                    height: 40,
                    child: Icon(
                      Icons.location_on_rounded,
                      color: colors.danger,
                      size: 40,
                    ),
                  ),
                  Marker(
                    point: dropoffPoint,
                    width: 40,
                    height: 40,
                    child: Icon(
                      Icons.flag_rounded,
                      color: colors.success,
                      size: 40,
                    ),
                  ),
                  if (driverPos != null)
                    Marker(
                      point: driverPos,
                      width: 60,
                      height: 60,
                      child: Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: colors.primaryAction,
                          shape: BoxShape.circle,
                          border: Border.all(color: colors.surface, width: 3),
                          boxShadow: AppShadows.medium,
                        ),
                        child: const Icon(
                          Icons.local_shipping_rounded,
                          color: Colors.white,
                          size: 28,
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),

          // Top Navigation Controls
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: 16.0,
                vertical: 8.0,
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  _buildCircleButton(Icons.close, () => Navigator.pop(context)),
                  _buildCircleButton(Icons.gps_fixed_rounded, () {
                    final pos = ref.read(latestGpsPositionProvider);
                    if (pos != null) _mapController.move(pos, 15);
                  }),
                ],
              ),
            ),
          ),

          // Bottom Info Sheet
          Positioned.fill(
            child: DraggableScrollableSheet(
              initialChildSize: 0.45,
              minChildSize: 0.14,
              maxChildSize: 0.62,
              snap: true,
              snapSizes: const [0.14, 0.45, 0.62],
              builder: (context, scrollController) {
                return Container(
                  decoration: BoxDecoration(
                    color: colors.surface,
                    borderRadius: const BorderRadius.vertical(
                      top: Radius.circular(32),
                    ),
                    boxShadow: AppShadows.heavy,
                  ),
                  child: ListView(
                    controller: scrollController,
                    padding: const EdgeInsets.fromLTRB(24, 12, 24, 24),
                    children: [
                      // Drag handle
                      Center(
                        child: Container(
                          width: 40,
                          height: 4,
                          decoration: BoxDecoration(
                            color: colors.outline,
                            borderRadius: BorderRadius.circular(2),
                          ),
                        ),
                      ),
                      const SizedBox(height: 20),

                      // Phase indicator (always visible)
                      if (activeTrip != null)
                        _buildPhaseIndicator(activeTrip, colors),

                      const SizedBox(height: 16),

                      // Trip context
                      if (activeTrip != null) _buildTripContext(activeTrip, colors),

                      if (hasError)
                        ..._buildErrorRetry(colors)
                      else
                        ...([
                          const Padding(
                            padding: EdgeInsets.symmetric(vertical: 12),
                            child: Divider(height: 1),
                          ),

                          _buildEtaDistanceRow(
                            activeTrip,
                            colors,
                            driverPos: driverPos,
                          ),

                          const SizedBox(height: 24),

                          _buildActionButton(
                            activeTrip,
                            activeTripAsync.isLoading,
                            colors,
                          ),
                        ]),
                    ],
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _buildErrorRetry(AppSemanticColors colors) {
    return [
      const SizedBox(height: 8),
      Icon(Icons.cloud_off_rounded, size: 36, color: colors.danger),
      const SizedBox(height: 8),
      Text(
        context.tr('tracking_could_not_load_trip'),
        style: TextStyle(
          fontSize: 15,
          fontWeight: FontWeight.w700,
          color: colors.primaryText,
        ),
      ),
      const SizedBox(height: 4),
      Text(
        context.tr('common_check_connection'),
        textAlign: TextAlign.center,
        style: TextStyle(fontSize: 13, color: colors.secondaryText),
      ),
      const SizedBox(height: 16),
      SizedBox(
        width: double.infinity,
        child: ElevatedButton.icon(
          onPressed: _tripId != null
              ? () => ref.read(activeTripProvider.notifier).loadTrip(_tripId!)
              : null,
          icon: const Icon(Icons.refresh_rounded, size: 18),
          label: Text(
            context.tr('common_retry'),
            style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
          ),
          style: ElevatedButton.styleFrom(
            backgroundColor: colors.primaryAction,
            foregroundColor: Colors.white,
            minimumSize: const Size(double.infinity, 52),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
            elevation: 0,
          ),
        ),
      ),
      const SizedBox(height: 8),
    ];
  }

  Widget _buildCircleButton(IconData icon, VoidCallback onTap) {
    final colors = context.appColors;
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: colors.surface,
          shape: BoxShape.circle,
          boxShadow: AppShadows.light,
        ),
        child: Icon(icon, color: colors.primaryText, size: 24),
      ),
    );
  }

  Widget _buildPhaseIndicator(Trip trip, AppSemanticColors colors) {
    final status = trip.status;
    final isPickupDone =
        status == 'cargo_picked' ||
        status == 'in_transit' ||
        status == 'arrived_at_dropoff' ||
        status == 'delivered' ||
        status == 'completed';
    final isInTransitDone =
        status == 'arrived_at_dropoff' ||
        status == 'delivered' ||
        status == 'completed';
    final isPickupActive = status == 'assigned' ||
        status == 'scheduled' ||
        status == 'driver_arriving' ||
        status == 'arrived_at_pickup';
    final isInTransitActive =
        status == 'cargo_picked' || status == 'in_transit';
    final isDropoffReached =
        status == 'arrived_at_dropoff' ||
        status == 'delivered' ||
        status == 'completed';

    return Row(
      children: [
        _phaseStep(
          label: context.tr('tracking_pickup'),
          icon: isPickupDone ? Icons.check_circle : Icons.location_on,
          isActive: isPickupActive || isPickupDone,
          isDone: isPickupDone,
          color: colors,
        ),
        Expanded(
          child: Container(
            height: 2,
            margin: const EdgeInsets.symmetric(horizontal: 6),
            decoration: BoxDecoration(
              color: isPickupDone ? colors.success : colors.outline,
              borderRadius: BorderRadius.circular(1),
            ),
          ),
        ),
        _phaseStep(
          label: context.tr('tracking_in_transit'),
          icon: isInTransitDone ? Icons.check_circle : Icons.local_shipping,
          isActive: isInTransitActive || isInTransitDone,
          isDone: isInTransitDone,
          color: colors,
        ),
        Expanded(
          child: Container(
            height: 2,
            margin: const EdgeInsets.symmetric(horizontal: 6),
            decoration: BoxDecoration(
              color: isInTransitDone ? colors.success : colors.outline,
              borderRadius: BorderRadius.circular(1),
            ),
          ),
        ),
        _phaseStep(
          label: context.tr('tracking_dropoff'),
          icon: isDropoffReached ? Icons.check_circle : Icons.flag,
          isActive: isDropoffReached,
          isDone: isDropoffReached,
          color: colors,
        ),
      ],
    );
  }

  Widget _phaseStep({
    required String label,
    required IconData icon,
    required bool isActive,
    required bool isDone,
    required AppSemanticColors color,
  }) {
    final effectiveColor = isDone
        ? color.success
        : isActive
        ? color.primaryAction
        : color.outline;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, color: effectiveColor, size: 22),
        const SizedBox(height: 4),
        Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: isActive ? FontWeight.w700 : FontWeight.w500,
            color: effectiveColor,
          ),
        ),
      ],
    );
  }

  Widget _buildTripContext(Trip trip, AppSemanticColors colors) {
    final cargoLabel = trip.cargoType ?? trip.cargoDescription;
    final hasCargo = cargoLabel != null && cargoLabel.isNotEmpty;
    final hasWeight = trip.weightKg != null;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 4),
      decoration: BoxDecoration(
        color: colors.surfaceVariant,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        children: [
          // Pickup address row
          Row(
            children: [
              Icon(Icons.tour_rounded, size: 16, color: colors.danger),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  trip.pickupAddress,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: colors.primaryText,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          // Dropoff address row
          Row(
            children: [
              Icon(Icons.flag_rounded, size: 16, color: colors.success),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  trip.dropoffAddress,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: colors.primaryText,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          // Customer + Cargo + Price row
          Row(
            children: [
              if (trip.customerName != null &&
                  trip.customerName!.isNotEmpty) ...[
                Icon(
                  Icons.person_outline,
                  size: 15,
                  color: colors.secondaryText,
                ),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    trip.customerName!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: colors.primaryText,
                    ),
                  ),
                ),
                if (trip.customerPhone != null &&
                    trip.customerPhone!.isNotEmpty) ...[
                  const SizedBox(width: 4),
                  GestureDetector(
                    onTap: () => _launchPhone(trip.customerPhone!),
                    child: Icon(
                      Icons.phone,
                      size: 14,
                      color: colors.primaryAction,
                    ),
                  ),
                ],
                const SizedBox(width: 12),
              ],
              if (hasCargo || hasWeight) ...[
                Icon(
                  Icons.inventory_2_outlined,
                  size: 15,
                  color: colors.secondaryText,
                ),
                const SizedBox(width: 4),
                Flexible(
                  child: Text(
                    hasCargo ? cargoLabel : '',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 12, color: colors.secondaryText),
                  ),
                ),
                if (hasWeight) ...[
                  const SizedBox(width: 4),
                  Text(
                    '${trip.weightKg!.toStringAsFixed(0)} kg',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: colors.secondaryText,
                    ),
                  ),
                ],
                const SizedBox(width: 12),
              ],
              Icon(
                Icons.monetization_on_outlined,
                size: 15,
                color: colors.success,
              ),
              const SizedBox(width: 4),
              Text(
                '${trip.estimatedPrice.toStringAsFixed(0)} ETB',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: colors.success,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _launchPhone(String phone) async {
    final uri = Uri.parse('tel:$phone');
    try {
      await launchUrl(uri);
    } catch (_) {}
  }

  Widget _buildEtaDistanceRow(
    Trip? trip,
    AppSemanticColors colors, {
    LatLng? driverPos,
  }) {
    // Compute real GPS distance to pickup when the trip is assigned.
    final isAssignedOrScheduled = trip?.status == 'assigned' ||
        trip?.status == 'scheduled' ||
        trip?.status == 'driver_arriving' ||
        trip?.status == 'arrived_at_pickup';
    final double? gpsDistance =
        (isAssignedOrScheduled && driverPos != null)
        ? LocationUtils.haversineKm(
            driverPos.latitude,
            driverPos.longitude,
            trip!.pickupLat,
            trip.pickupLng,
          )
        : null;

    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        // ── LEFT column ─────────────────────────────────────────────
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Text(
                  isAssignedOrScheduled
                      ? (gpsDistance?.toStringAsFixed(1) ?? '--')
                      : (trip?.distanceKm?.toStringAsFixed(1) ?? '--'),
                  style: TextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w900,
                    color: colors.primaryAction,
                  ),
                ),
                const SizedBox(width: 4),
                Text(
                  isAssignedOrScheduled
                      ? (gpsDistance != null ? context.tr('common_km') : '')
                      : context.tr('common_km'),
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: colors.secondaryText,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              isAssignedOrScheduled
                  ? context.tr('tracking_distance_to_pickup')
                  : (trip != null &&
                            (trip.isInTransit || trip.isArrivedAtDropoff)
                        ? context.tr('tracking_arrival_eta')
                        : _localizedStatus(trip?.status, context)),
              style: TextStyle(
                fontSize: 13,
                color: colors.secondaryText,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
        // ── RIGHT column ────────────────────────────────────────────
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                Text(
                  trip?.distanceKm?.toStringAsFixed(1) ?? '--',
                  style: TextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w900,
                    color: colors.primaryText,
                  ),
                ),
                const SizedBox(width: 4),
                Text(
                  context.tr('common_km'),
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: colors.secondaryText,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 4),
            Text(
              trip != null &&
                      (trip.status == 'assigned' ||
                          trip.status == 'scheduled' ||
                          trip.status == 'driver_arriving' ||
                          trip.status == 'arrived_at_pickup')
                  ? context.tr('tracking_trip_distance')
                  : context.tr('tracking_remaining_distance'),
              style: TextStyle(
                fontSize: 12,
                color: colors.secondaryText,
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildActionButton(
    Trip? trip,
    bool isLoading,
    AppSemanticColors colors,
  ) {
    final config = _actionButtonConfig(trip, colors, context);
    return ElevatedButton(
      onPressed: trip == null
          ? null
          : () async {
              try {
                if (trip.status == 'assigned' ||
                    trip.status == 'driver_arriving' ||
                    trip.isAccepted ||
                    trip.isArrivedAtPickup) {
                  if (!mounted) return;
                  Navigator.pushReplacementNamed(
                    context,
                    AppRoutes.pickupConfirmation,
                    arguments: {'tripId': trip.id},
                  );
                  return;
                }

                if (trip.isCompleted || trip.isCancelled) return;

                // Pickup proof sent; the trip moves to IN_TRANSIT only after the
                // customer confirms (or the 10-minute auto-confirm).
                if (trip.status == 'cargo_picked' && trip.awaitingPickupConfirmation) {
                  await ref.read(activeTripProvider.notifier).loadTrip(trip.id);
                  if (!mounted) return;
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(trip.statusLabel)),
                  );
                  return;
                }

                // Delivery proof sent: wait for the customer's confirmation.
                if (trip.isArrivedAtDropoff && trip.deliveryProofSubmitted) {
                  if (!mounted) return;
                  Navigator.pushReplacementNamed(
                    context,
                    AppRoutes.deliveryPendingConfirmation,
                    arguments: {'tripId': trip.id},
                  );
                  return;
                }

                if (trip.status == 'cargo_picked' ||
                    trip.status == 'in_transit') {
                  final result = await ref
                      .read(activeTripProvider.notifier)
                      .updateStatus('arrived_at_dropoff');
                  if (result == null && mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      SnackBar(
                        content: Text(context.tr('tracking_failed_update_status')),
                      ),
                    );
                    return;
                  }
                  if (!mounted) return;
                  Navigator.pushReplacementNamed(
                    context,
                    AppRoutes.dropoffConfirmation,
                    arguments: {'tripId': trip.id},
                  );
                  return;
                }

                if (trip.isArrivedAtDropoff) {
                  if (!mounted) return;
                  Navigator.pushReplacementNamed(
                    context,
                    AppRoutes.dropoffConfirmation,
                    arguments: {'tripId': trip.id},
                  );
                  return;
                }
              } catch (e) {
                if (!mounted) return;
                final messageText = NetworkErrorMapper.displayMessage(
                  e,
                  translate: (key) => context.tr(key),
                );
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(messageText),
                    backgroundColor: Theme.of(context).colorScheme.error,
                  ),
                );
              }
            },
      style: ElevatedButton.styleFrom(
        backgroundColor: config.backgroundColor,
        foregroundColor: Colors.white,
        minimumSize: const Size(double.infinity, 56),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        elevation: 0,
      ),
      child: isLoading && trip == null
          ? const SizedBox(
              width: 24,
              height: 24,
              child: CircularProgressIndicator(
                strokeWidth: 2.5,
                valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
              ),
            )
          : Text(
              config.label,
              style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
    );
  }
}

class _ButtonConfig {
  final String label;
  final Color backgroundColor;

  const _ButtonConfig({required this.label, required this.backgroundColor});
}

_ButtonConfig _actionButtonConfig(Trip? trip, AppSemanticColors colors, BuildContext context) {
  if (trip == null) {
    return _ButtonConfig(
      label: context.tr('tracking_arrived_pickup'),
      backgroundColor: colors.primaryAction,
    );
  }

  if (trip.isDelivered) {
    return _ButtonConfig(label: context.tr('tracking_delivered'), backgroundColor: colors.outline);
  }
  if (trip.isCompleted) {
    return _ButtonConfig(label: context.tr('tracking_completed'), backgroundColor: colors.outline);
  }
  if (trip.isCancelled) {
    return _ButtonConfig(label: context.tr('tracking_cancelled'), backgroundColor: colors.outline);
  }
  if (trip.isScheduled ||
      trip.status == 'assigned' ||
      trip.status == 'driver_arriving' ||
      trip.isAccepted ||
      trip.isArrivedAtPickup) {
    return _ButtonConfig(
      label: context.tr('tracking_arrived_pickup'),
      backgroundColor: colors.primaryAction,
    );
  }
  if (trip.status == 'cargo_picked' && trip.awaitingPickupConfirmation) {
    return _ButtonConfig(label: trip.statusLabel, backgroundColor: colors.outline);
  }
  if (trip.isArrivedAtDropoff && trip.deliveryProofSubmitted) {
    return _ButtonConfig(
      label: context.tr('home_awaiting_customer_confirmation'),
      backgroundColor: colors.outline,
    );
  }
  if (trip.status == 'cargo_picked') {
    return _ButtonConfig(
      label: context.tr('tracking_arrived_dropoff'),
      backgroundColor: colors.primaryAction,
    );
  }
  if (trip.status == 'in_transit') {
    return _ButtonConfig(
      label: context.tr('tracking_arrived_dropoff'),
      backgroundColor: colors.primaryAction,
    );
  }
  if (trip.isArrivedAtDropoff) {
    return _ButtonConfig(
      label: context.tr('tracking_confirm_dropoff'),
      backgroundColor: colors.primaryAction,
    );
  }

  return _ButtonConfig(
    label: context.tr('tracking_arrived_dropoff'),
    backgroundColor: colors.primaryAction,
  );
}

String _localizedStatus(String? status, BuildContext context) {
  switch (status) {
    case 'scheduled':
      return context.tr('tracking_scheduled');
    case 'assigned':
    case 'driver_arriving':
      return context.tr('tracking_assigned');
    case 'arrived_at_pickup':
      return context.tr('tracking_arrived_pickup');
    case 'cargo_picked':
      return context.tr('tracking_cargo_picked');
    case 'in_transit':
      return context.tr('tracking_in_transit');
    case 'arrived_at_dropoff':
      return context.tr('tracking_arrived_dropoff');
    case 'delivered':
      return context.tr('tracking_delivered');
    case 'completed':
      return context.tr('tracking_completed');
    case 'cancelled':
    case 'failed':
      return context.tr('tracking_cancelled');
    default:
      return status ?? context.tr('common_error');
  }
}
