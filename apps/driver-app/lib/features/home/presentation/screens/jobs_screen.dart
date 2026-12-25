import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/app_routes.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/utils/location_utils.dart';
import '../../../../core/utils/vehicle_labels.dart';
import '../../models/shipment_offer.dart';
import '../../models/trip.dart';
import '../../providers/job_provider.dart';
import '../../../../core/providers/gps_broadcast_provider.dart';
import '../widgets/shipper_info_card.dart';
import '../../data/trip_repository.dart';

class JobsScreen extends ConsumerStatefulWidget {
  const JobsScreen({super.key});

  @override
  ConsumerState<JobsScreen> createState() => _JobsScreenState();
}

class _JobsScreenState extends ConsumerState<JobsScreen> {
  String _activeTab = 'Available';
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _refreshTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (!mounted) return;
      if (ModalRoute.of(context)?.isCurrent != true) return;
      
      if (_activeTab == 'Available') {
        ref.invalidate(availableJobsProvider);
      } else if (_activeTab == 'Accepted') {
        ref.invalidate(jobsByStatusProvider('accepted'));
      }
    });
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  void _onTabChanged(String tab) {
    setState(() => _activeTab = tab);
    if (tab == 'Available') {
      ref.invalidate(availableJobsProvider);
    } else if (tab == 'Accepted') {
      ref.invalidate(jobsByStatusProvider('accepted'));
    } else if (tab == 'Scheduled') {
      ref.invalidate(scheduledJobsProvider);
    }
  }

  void _navigateWithTripId(String route, String? tripId) {
    if (tripId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('jobs_trip_not_available'))),
      );
      return;
    }
    if (!mounted) return;
    Navigator.pushNamed(
      context,
      route,
      arguments: {'tripId': tripId},
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 16),
        // Tab Selector
        Container(
          margin: const EdgeInsets.symmetric(horizontal: 16),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: BoxDecoration(
            color: colors.surface,
            boxShadow: AppShadows.light,
            borderRadius: BorderRadius.circular(12),
          ),
          child: Row(
            children: [
              _buildTabButton('Available'),
              const SizedBox(width: 8),
              _buildTabButton('Accepted'),
              const SizedBox(width: 8),
              _buildTabButton('Scheduled'),
            ],
          ),
        ),

        Expanded(
          child: _activeTab == 'Available'
              ? _buildAvailableJobs()
              : _activeTab == 'Accepted'
                  ? _buildAcceptedJobs()
                  : _buildScheduledJobs(),
        ),
      ],
    );
  }

  Widget _buildTabButton(String label) {
    bool isActive = _activeTab == label;
    final colors = context.appColors;

    return Expanded(
      child: GestureDetector(
        onTap: () => _onTabChanged(label),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 200),
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(
            color: isActive ? colors.primaryAction : colors.pageBackground,
            borderRadius: BorderRadius.circular(12),
            boxShadow: isActive ? AppShadows.heavy : AppShadows.light,
          ),
          child: Text(
            label == 'Available' ? context.tr('jobs_available') : (label == 'Accepted' ? context.tr('jobs_accepted') : context.tr('jobs_scheduled')),
            textAlign: TextAlign.center,
            style: TextStyle(
              color: isActive ? Colors.white : colors.secondaryText,
              fontWeight: isActive ? FontWeight.w800 : FontWeight.w600,
              fontSize: 13,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildAvailableJobs() {
    final offersAsync = ref.watch(availableJobsProvider);
    return offersAsync.when(
      data: (offers) => _buildJobCards(offers),
      loading: () => _buildLoadingState(),
      error: (error, _) => _buildErrorState(isAvailableTab: true),
    );
  }

  Widget _buildAcceptedJobs() {
    final offersAsync = ref.watch(jobsByStatusProvider('accepted'));
    return offersAsync.when(
      data: (offers) => _buildJobCards(
        offers.where((o) => o.shipment.scheduleType != 'scheduled' && o.shipment.status != 'cancelled').toList(),
      ),
      loading: () => _buildLoadingState(),
      error: (error, _) => _buildErrorState(isAvailableTab: false),
    );
  }

  Widget _buildLoadingState() {
    final colors = context.appColors;
    return Center(
      child: CircularProgressIndicator(color: colors.primaryAction),
    );
  }

  Widget _buildErrorState({bool isAvailableTab = true}) {
    final colors = context.appColors;
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(Icons.cloud_off, size: 48, color: colors.outline),
          const SizedBox(height: 12),
          Text(
            context.tr('common_network_disconnected'),
            style: TextStyle(color: colors.secondaryText, fontSize: 16),
          ),
          const SizedBox(height: 8),
          TextButton.icon(
            onPressed: () {
              if (_activeTab == 'Scheduled') {
                ref.invalidate(scheduledJobsProvider);
              } else if (isAvailableTab) {
                ref.invalidate(availableJobsProvider);
              } else {
                ref.invalidate(jobsByStatusProvider('accepted'));
              }
            },
            icon: const Icon(Icons.refresh, size: 18),
            label: Text(context.tr('jobs_retry')),
          ),
        ],
      ),
    );
  }

  Widget _buildScheduledJobs() {
    final scheduledAsync = ref.watch(scheduledJobsProvider);
    return scheduledAsync.when(
      data: (trips) {
        return RefreshIndicator(
          onRefresh: () async {
            ref.invalidate(scheduledJobsProvider);
          },
          child: LayoutBuilder(
            builder: (context, constraints) => trips.isEmpty
                ? ListView(
                    physics: const AlwaysScrollableScrollPhysics(),
                    children: [
                      SizedBox(
                        height: constraints.maxHeight,
                        child: _buildEmptyState(),
                      ),
                    ],
                  )
                : ListView.separated(
                    padding: const EdgeInsets.all(16),
                    itemCount: trips.length,
                    separatorBuilder: (context, index) => const SizedBox(height: 16),
                    itemBuilder: (context, index) => _buildScheduledCard(trips[index]),
                  ),
          ),
        );
      },
      loading: () => _buildLoadingState(),
      error: (error, _) => _buildErrorState(isAvailableTab: false),
    );
  }

  Widget _buildScheduledCard(Trip trip) {
    final colors = context.appColors;
    final isPastPickup = trip.scheduledPickupAt != null &&
        trip.scheduledPickupAt!.isBefore(DateTime.now());
    final minutesUntilPickup = trip.scheduledPickupAt != null
        ? trip.scheduledPickupAt!.difference(DateTime.now()).inMinutes
        : -1;
    final canActivate = trip.scheduledPickupAt != null &&
        ((isPastPickup && minutesUntilPickup >= -15) || (!isPastPickup && minutesUntilPickup <= 30));

    String countdownText;
    if (trip.scheduledPickupAt == null) {
      countdownText = context.tr('jobs_no_pickup_time');
    } else if (isPastPickup) {
      countdownText = context.tr('jobs_pickup_time_passed');
    } else {
      final diff = trip.scheduledPickupAt!.difference(DateTime.now());
      final days = diff.inDays;
      final hours = diff.inHours % 24;
      final minutes = diff.inMinutes % 60;
      if (days > 0) {
        countdownText = '${days}d ${hours}h ${minutes}m';
      } else if (hours > 0) {
        countdownText = '${hours}h ${minutes}m';
      } else {
        countdownText = '${minutes}m';
      }
    }

    final driverPos = ref.watch(latestGpsPositionProvider);
    final rawPickupDist = driverPos != null
        ? LocationUtils.haversineKm(
            driverPos.latitude,
            driverPos.longitude,
            trip.pickupLat,
            trip.pickupLng,
          )
        : null;
    final displayPickupDist = _formatDistance(rawPickupDist);
    final rawRouteDist = trip.distanceKm ?? LocationUtils.haversineKm(
      trip.pickupLat, trip.pickupLng, trip.dropoffLat, trip.dropoffLng,
    );
    final displayRouteDist = _formatDistance(rawRouteDist);
    final cargoDescription =
        trip.cargoDescription ?? trip.cargoType ?? context.tr('jobs_general');
    final weightStr = trip.weightKg != null
        ? (trip.weightKg! >= 1000
            ? '${(trip.weightKg! / 1000).toStringAsFixed(1)}T'
            : '${trip.weightKg!.toStringAsFixed(0)} kg')
        : '';

    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(24),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(32),
        boxShadow: AppShadows.heavy,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.tr('job_request_estimated_earnings'),
                    style: TextStyle(
                      fontSize: 10,
                      fontWeight: FontWeight.w800,
                      color: colors.secondaryText,
                      letterSpacing: 0.5,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.baseline,
                    textBaseline: TextBaseline.alphabetic,
                    children: [
                      Text(
                        trip.estimatedPrice.toStringAsFixed(0),
                        style: TextStyle(
                          fontSize: 28,
                          fontWeight: FontWeight.w900,
                          color: colors.primaryAction,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Text(
                        'ETB',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: colors.secondaryText,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
              TextButton.icon(
                onPressed: () => Navigator.pushNamed(
                  context,
                  AppRoutes.jobRequest,
                  arguments: {'tripId': trip.id},
                ),
                icon: Icon(Icons.visibility_outlined,
                    size: 16, color: colors.accent),
                label: Text(
                  context.tr('history_see_detail'),
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: colors.accent,
                  ),
                ),
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 20),
            child: Divider(height: 1, color: colors.pageBackground),
          ),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Column(
                children: [
                  Icon(
                    Icons.circle,
                    size: 12,
                    color: colors.accent,
                  ),
                  Container(
                    width: 2,
                    height: 30,
                    color: colors.outline,
                  ),
                  Icon(
                    Icons.location_on_rounded,
                    size: 16,
                    color: colors.danger,
                  ),
                ],
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.tr('jobs_pickup'),
                      style: TextStyle(
                        fontSize: 9,
                        fontWeight: FontWeight.w800,
                        color: colors.secondaryText,
                      ),
                    ),
                    Text(
                      trip.pickupLabel ?? trip.pickupCity ?? trip.pickupAddress,
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: colors.primaryText,
                      ),
                    ),
                    const SizedBox(height: 16),
                    Text(
                      context.tr('jobs_destination'),
                      style: TextStyle(
                        fontSize: 9,
                        fontWeight: FontWeight.w800,
                        color: colors.secondaryText,
                      ),
                    ),
                    Text(
                      trip.dropoffLabel ?? trip.dropoffCity ?? trip.dropoffAddress,
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: colors.primaryText,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 20),
          Row(
            children: [
              Icon(Icons.local_shipping_outlined,
                  size: 14, color: colors.accent),
              const SizedBox(width: 8),
              Text(
                '${context.tr('jobs_truck_type')}: ${vehicleTypeLabel(context, trip.vehicleType)}',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: colors.primaryText,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              Icon(Icons.near_me_outlined,
                  size: 14, color: colors.accent),
              const SizedBox(width: 8),
              Text(
                '${context.tr('jobs_distance_to_pickup')}: $displayPickupDist',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: colors.secondaryText,
                ),
              ),
            ],
          ),
          if (displayRouteDist.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Row(
                children: [
                  Icon(Icons.route_outlined,
                      size: 14, color: colors.accent),
                  const SizedBox(width: 8),
                  Text('${context.tr('jobs_trip_distance')}: $displayRouteDist',
                      style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: colors.secondaryText)),
                ],
              ),
            ),
          const SizedBox(height: 24),
          Row(
            children: [
              Expanded(
                child: _buildInfoTag(
                  Icons.inventory_2_outlined,
                  context.tr('jobs_cargo_label'),
                  cargoDescription,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _buildInfoTag(
                  Icons.monitor_weight_outlined,
                  context.tr('jobs_weight_label'),
                  weightStr,
                ),
              ),
            ],
          ),
          const SizedBox(height: 24),
          ShipperInfoCard(
            shipperName: trip.customerName ?? '',
            shipperPhone: trip.customerPhone ?? '',
          ),
          const SizedBox(height: 16),
          if (trip.scheduledPickupAt != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Row(
                children: [
                  Icon(Icons.schedule_outlined,
                      size: 22, color: colors.accent),
                  const SizedBox(width: 6),
                  Text('${context.tr('job_request_pickup_time')} ${_formatPickupTime(context, trip.scheduledPickupAt)}',
                      style: TextStyle(
                          fontSize: 21,
                          fontWeight: FontWeight.w800,
                          color: colors.primaryText)),
                ],
              ),
            ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: colors.accent.withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(8),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.timer_outlined, size: 14, color: colors.accent),
                const SizedBox(width: 6),
                Text(
                  countdownText,
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                    color: colors.accent,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  onPressed: canActivate
                      ? () => _activateScheduledTrip(trip.id)
                      : null,
                  icon: const Icon(Icons.play_arrow_rounded, size: 18),
                  label: Text(
                    canActivate ? context.tr('jobs_activate_now') : context.tr('jobs_available_at_pickup'),
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 12,
                    ),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: canActivate
                        ? colors.primaryAction
                        : colors.outline,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                    elevation: 0,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => _cancelScheduledTrip(trip),
                  icon: const Icon(Icons.close_rounded, size: 18),
                  label: Text(
                    context.tr('common_cancel'),
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 12,
                    ),
                  ),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: colors.danger,
                    side: BorderSide(color: colors.danger),
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _activateScheduledTrip(String tripId) async {
    try {
      final repository = ref.read(tripRepositoryProvider);
      await repository.activateScheduledTrip(tripId);
      if (!mounted) return;
      ref.invalidate(scheduledJobsProvider);
      _onTabChanged('Accepted');
    } catch (e) {
      if (!mounted) return;
      final message =
          '${context.tr('jobs_failed_to_activate')}: ${NetworkErrorMapper.displayMessage(e, translate: (key) => context.tr(key))}';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message)),
      );
    }
  }

  Future<void> _cancelScheduledTrip(Trip trip) async {
    final hoursUntilPickup = trip.scheduledPickupAt != null
        ? trip.scheduledPickupAt!.difference(DateTime.now()).inHours
        : 999;

    String warning;
    if (hoursUntilPickup > 2) {
      warning = context.tr('jobs_cancel_warning_early');
    } else {
      warning = context.tr('jobs_cancel_warning_late');
    }

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(context.tr('jobs_cancel_booking')),
        content: Text(warning),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: Text(context.tr('jobs_keep_booking')),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: Colors.red),
            onPressed: () => Navigator.pop(ctx, true),
            child: Text(context.tr('jobs_yes_cancel')),
          ),
        ],
      ),
    );

    if (confirmed != true) return;

    try {
      final repository = ref.read(tripRepositoryProvider);
      await repository.updateTripStatus(trip.id, 'cancelled');
      if (!mounted) return;
      ref.invalidate(scheduledJobsProvider);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('jobs_trip_cancelled'))),
      );
    } catch (e) {
      if (!mounted) return;
      final message =
          '${context.tr('jobs_failed_to_cancel')}: ${NetworkErrorMapper.displayMessage(e, translate: (key) => context.tr(key))}';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message)),
      );
    }
  }

  Widget _buildJobCards(List<ShipmentOffer> offers) {
    final driverPos = ref.watch(latestGpsPositionProvider);

    return RefreshIndicator(
      onRefresh: () async {
        if (_activeTab == 'Available') {
          ref.invalidate(availableJobsProvider);
        } else {
          ref.invalidate(jobsByStatusProvider('accepted'));
        }
        // ref.invalidate(latestGpsPositionProvider); // Managed continuously by GpsBroadcastNotifier
      },
      child: offers.isEmpty
          ? ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                SizedBox(
                  height: MediaQuery.of(context).size.height * 0.6,
                  child: _buildEmptyState(),
                ),
              ],
            )
          : ListView.separated(
              key: ValueKey(_activeTab),
              padding: const EdgeInsets.all(16),
              itemCount: offers.length,
              separatorBuilder: (context, index) => const SizedBox(height: 16),
              itemBuilder: (context, index) {
                final o = offers[index];

          // Real driver → pickup distance (GPS-based where available)
          final rawPickupDist = o.shipment.distanceToPickupKm(
            driverPos?.latitude,
            driverPos?.longitude,
          );
          final displayPickupDist = _formatDistance(rawPickupDist);

          // Pickup → dropoff distance from API / Haversine fallback
          final rawRouteDist = o.shipment.distanceKm ?? o.shipment.routeDistanceKm;
          final displayRouteDist = _formatDistance(rawRouteDist);

          return _buildJobCard(
            truckType: o.shipment.vehicleCategoryName ??
                o.shipment.vehicleType ??
                context.tr('vehicle_default'),
            distance: displayPickupDist,
            tripDistance: displayRouteDist,
            pickup: o.shipment.composedShortPickupAddress,
            dropoff: o.shipment.composedShortDropoffAddress,
            price: o.shipment.estimatedPrice.toStringAsFixed(0),
            estTime: _formatPickupTime(context, o.shipment.pickupTime),
            cargo: () {
              final parts = <String>[];
              if (o.shipment.cargoType != null &&
                  o.shipment.cargoType!.isNotEmpty) {
                parts.add(o.shipment.cargoType!);
              }
              if (o.shipment.cargoDescription != null &&
                  o.shipment.cargoDescription!.isNotEmpty) {
                parts.add(o.shipment.cargoDescription!);
              }
              return parts.isNotEmpty ? parts.join(' - ') : context.tr('jobs_general');
            }(),
            weight: o.shipment.weightKg != null
                ? (o.shipment.weightKg! >= 1000
                    ? '${(o.shipment.weightKg! / 1000).toStringAsFixed(1)}T'
                    : '${o.shipment.weightKg!.toStringAsFixed(0)} kg')
                : '',
            shipperName: o.shipment.customerName ?? '',
            shipperPhone: o.shipment.customerPhone ?? '',
            isAccepted: o.status == 'accepted',
            isRejected: o.status == 'rejected',
            thisOfferId: o.id,
            thisTripId: o.tripId,
          );
        },
      ),
    );
  }

  Widget _buildEmptyState() {
    final colors = context.appColors;
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(
            Icons.assignment_late_outlined,
            size: 64,
            color: colors.outline,
          ),
          const SizedBox(height: 16),
          Text(
            _activeTab == 'Available' ? context.tr('jobs_no_available') : (_activeTab == 'Accepted' ? context.tr('jobs_no_accepted') : context.tr('jobs_no_scheduled')),
            style: TextStyle(
              color: colors.secondaryText,
              fontWeight: FontWeight.w600,
              fontSize: 16,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildJobCard({
    required String truckType,
    required String distance,
    String tripDistance = '',
    required String pickup,
    required String dropoff,
    required String price,
    required String estTime,
    required String cargo,
    required String weight,
    required String shipperName,
    required String shipperPhone,
    String thisOfferId = '',
    String? thisTripId,
    bool isAccepted = false,
    bool isRejected = false,
  }) {
    final colors = context.appColors;

    if (isAccepted || isRejected) {
      return Container(
        margin: const EdgeInsets.only(bottom: 16),
        padding: const EdgeInsets.all(24),
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: BorderRadius.circular(32),
          boxShadow: AppShadows.heavy,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.tr('job_request_estimated_earnings'),
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        color: colors.secondaryText,
                        letterSpacing: 0.5,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.baseline,
                      textBaseline: TextBaseline.alphabetic,
                      children: [
                        Text(
                          price,
                          style: TextStyle(
                            fontSize: 28,
                            fontWeight: FontWeight.w900,
                            color: isRejected
                                ? colors.accent
                                : colors.primaryAction,
                          ),
                        ),
                        const SizedBox(width: 6),
                        Text(
                          'ETB',
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: colors.secondaryText,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
                if (isAccepted)
                  TextButton.icon(
                    onPressed: () => Navigator.pushNamed(
                      context,
                      AppRoutes.jobRequest,
                      arguments: {'offerId': thisOfferId},
                    ),
                    icon: Icon(Icons.visibility_outlined,
                        size: 16, color: colors.accent),
                    label: Text(
                      context.tr('history_see_detail'),
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: colors.accent,
                      ),
                    ),
                  ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 20),
              child: Divider(height: 1, color: colors.pageBackground),
            ),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Column(
                  children: [
                    Icon(
                      Icons.circle,
                      size: 12,
                      color: colors.accent,
                    ),
                    Container(
                      width: 2,
                      height: 30,
                      color: colors.outline,
                    ),
                    Icon(
                      Icons.location_on_rounded,
                      size: 16,
                      color: colors.danger,
                    ),
                  ],
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        context.tr('jobs_pickup'),
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          color: colors.secondaryText,
                        ),
                      ),
                      Text(
                        pickup,
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: colors.primaryText,
                        ),
                      ),
                      const SizedBox(height: 16),
                      Text(
                        context.tr('jobs_destination'),
                        style: TextStyle(
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          color: colors.secondaryText,
                        ),
                      ),
                      Text(
                        dropoff,
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: colors.primaryText,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),
            // ── Truck type ───────────────────────────────────────────
            Row(
              children: [
                Icon(Icons.local_shipping_outlined,
                    size: 14, color: colors.accent),
                const SizedBox(width: 8),
                Text(
                  '${context.tr('jobs_truck_type')}: $truckType',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: colors.primaryText,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            // ── Driver distance (to pickup) ──────────────────────────
            Row(
              children: [
                Icon(Icons.near_me_outlined,
                    size: 14, color: colors.accent),
                const SizedBox(width: 8),
                Text(
                  '${context.tr('jobs_distance_to_pickup')}: $distance',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: colors.secondaryText,
                  ),
                ),
              ],
            ),
            // ── 4b. Trip distance (pickup → dropoff) ──────────────────
            if (tripDistance.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(
                  children: [
                    Icon(Icons.route_outlined,
                        size: 14, color: colors.accent),
                    const SizedBox(width: 8),
                    Text('${context.tr('jobs_trip_distance')}: $tripDistance',
                        style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: colors.secondaryText)),
                  ],
                ),
              ),
            const SizedBox(height: 24),
            Row(
              children: [
                Expanded(
                  child: _buildInfoTag(
                    Icons.inventory_2_outlined,
                    context.tr('jobs_cargo_label'),
                    cargo,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: _buildInfoTag(
                    Icons.monitor_weight_outlined,
                    context.tr('jobs_weight_label'),
                    weight,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 24),
            isAccepted
                ? ShipperInfoCard(
                    shipperName: shipperName,
                    shipperPhone: shipperPhone,
                  )
                : Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    decoration: BoxDecoration(
                      color: colors.danger.withValues(alpha: 0.1),
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Text(
                      context.tr('jobs_job_rejected'),
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: colors.danger,
                        fontWeight: FontWeight.w900,
                        fontSize: 16,
                      ),
                    ),
                  ),
            if (isAccepted) ...[
              const SizedBox(height: 20),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: ElevatedButton.icon(
                  onPressed: () =>
                      _navigateWithTripId(AppRoutes.tracking, thisTripId),
                  icon: const Icon(Icons.navigation_rounded, size: 20),
                  label: Text(
                    context.tr('jobs_action_track'),
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 14,
                    ),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: colors.primaryAction,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                    elevation: 0,
                  ),
                ),
              ),
            ],
          ],
        ),
      );
    }

    // ── Available Job Card ──────────────────────────────────────────────
    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(16),
        boxShadow: AppShadows.medium,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // ── 1. Earnings hero (driver-to-pickup distance now below route) ──
          Text(
            context.tr('job_request_estimated_earnings'),
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w800,
              color: colors.secondaryText,
              letterSpacing: 0.5,
            ),
          ),
          const SizedBox(height: 8),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(
                price,
                style: TextStyle(
                  fontSize: 28,
                  fontWeight: FontWeight.w900,
                  color: colors.primaryText,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                'ETB',
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: colors.secondaryText,
                ),
              ),
            ],
          ),
          const SizedBox(height: 20),
          // ── Divider ─────────────────────────────────────────────────
          Container(height: 1, color: colors.outline.withValues(alpha: 0.35)),
          const SizedBox(height: 20),
          // ── 2. Route: Pickup → Dropoff ──────────────────────────────
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  width: 16,
                  child: Column(
                    children: [
                      SizedBox(height: (16 - 12) / 2), // 2px vertical align
                      Icon(Icons.circle, size: 12, color: colors.accent),
                      Expanded(
                        child: Center(
                          child: Container(
                            width: 2,
                            color: colors.outline,
                          ),
                        ),
                      ),
                      Icon(Icons.location_on_rounded,
                          size: 14, color: colors.danger),
                    ],
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(height: (16 - 12) / 2),
                      Text(context.tr('jobs_pickup'),
                          style: TextStyle(
                              fontSize: 9,
                              fontWeight: FontWeight.w800,
                              color: colors.secondaryText)),
                      Text(pickup,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: colors.primaryText)),
                      const SizedBox(height: 16),
                      Text(context.tr('jobs_destination'),
                          style: TextStyle(
                              fontSize: 9,
                              fontWeight: FontWeight.w800,
                              color: colors.secondaryText)),
                      Text(dropoff,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: colors.primaryText)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          // ── 3. Truck type ───────────────────────────────────────────
          Row(
            children: [
              Icon(Icons.local_shipping_outlined,
                  size: 13, color: colors.accent),
              const SizedBox(width: 6),
              Text('${context.tr('jobs_truck_type')}: $truckType',
                  style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: colors.primaryText)),
            ],
          ),
          const SizedBox(height: 6),
          // ── 4. Driver distance to pickup ────────────────────────────
          Row(
            children: [
              Icon(Icons.near_me_outlined,
                  size: 13, color: colors.accent),
              const SizedBox(width: 6),
              Text('${context.tr('jobs_distance_to_pickup')}: $distance',
                  style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: colors.secondaryText)),
            ],
          ),
          // ── 5. Pickup time (compact) ────────────────────────────────
          if (estTime.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Row(
                children: [
                  Icon(Icons.schedule_outlined,
                      size: 22, color: colors.accent),
                  const SizedBox(width: 6),
                  Text('${context.tr('job_request_pickup_time')} $estTime',
                      style: TextStyle(
                          fontSize: 21,
                          fontWeight: FontWeight.w800,
                          color: colors.primaryText)),
                ],
              ),
            ),
          const SizedBox(height: 20),
          // ── Divider ─────────────────────────────────────────────────
          Container(height: 1, color: colors.outline.withValues(alpha: 0.35)),
          const SizedBox(height: 16),
          // ── 4. Info tags: cargo + weight ────────────────────────────
          Row(
            children: [
              Expanded(
                child:
                    _buildInfoTag(Icons.inventory_2_outlined, context.tr('jobs_cargo_label'), cargo),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _buildInfoTag(
                    Icons.monitor_weight_outlined, context.tr('jobs_weight_label'), weight),
              ),
            ],
          ),
          const SizedBox(height: 16),
          // ── 5. See Detail button — right-aligned, 48px touch target ──
          Align(
            alignment: Alignment.centerRight,
            child: SizedBox(
              height: 48,
              child: ElevatedButton(
                onPressed: () => Navigator.pushNamed(
                  context,
                  AppRoutes.jobRequest,
                  arguments: {'offerId': thisOfferId},
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: colors.primaryAction,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(horizontal: 24),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                  elevation: 0,
                ),
                child: Text(
                  context.tr('history_see_detail'),
                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildInfoTag(IconData icon, String label, String value) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: colors.selectedSurface.withValues(alpha: 0.4),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Icon(icon, size: 14, color: colors.accent),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 9,
                    fontWeight: FontWeight.w600,
                    color: colors.secondaryText,
                  ),
                ),
                Text(
                  value,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: colors.primaryText,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  String _formatDistance(double? km) {
    if (km == null) return '\u2014'; // em-dash — communicates "unavailable"
    return '${km.toStringAsFixed(1)} km';
  }

  String _formatPickupTime(BuildContext context, DateTime? dt) {
    if (dt == null) return '';
    final localDt = dt.toLocal();
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final pickupDate = DateTime(localDt.year, localDt.month, localDt.day);

    final hour12 = localDt.hour % 12 == 0 ? 12 : localDt.hour % 12;
    final minute = localDt.minute.toString().padLeft(2, '0');
    final period = localDt.hour >= 12 ? 'PM' : 'AM';
    final timeStr = '$hour12:$minute $period';
    
    final atStr = context.tr('common_at');

    if (pickupDate == today) {
      final todayStr = context.tr('common_today').toLowerCase();
      return '$todayStr $atStr $timeStr';
    } else if (pickupDate == today.add(const Duration(days: 1))) {
      final tomorrowStr = context.tr('common_tomorrow').toLowerCase();
      return '$tomorrowStr $atStr $timeStr';
    } else {
      final monthKeys = [
        'month_jan', 'month_feb', 'month_mar', 'month_apr', 'month_may', 'month_jun',
        'month_jul', 'month_aug', 'month_sep', 'month_oct', 'month_nov', 'month_dec',
      ];
      final monthStr = context.tr(monthKeys[localDt.month - 1]);
      return '$monthStr ${localDt.day} $atStr $timeStr';
    }
  }
}


