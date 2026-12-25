import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/utils/vehicle_labels.dart';
import '../../../../core/localization/app_localizations.dart';
import 'history_detail_screen.dart';
import '../../models/trip.dart';
import '../../providers/job_provider.dart';
import '../../providers/trip_provider.dart';

class HistoryScreen extends ConsumerStatefulWidget {
  const HistoryScreen({super.key});

  @override
  ConsumerState<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends ConsumerState<HistoryScreen> {
  String _activeTab = 'Completed';

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 16),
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
              _buildTabButton(context, 'Completed'),
              const SizedBox(width: 8),
              _buildTabButton(context, 'Rejected'),
              const SizedBox(width: 8),
              _buildTabButton(context, 'Cancelled'),
            ],
          ),
        ),
        Expanded(
          child: _activeTab == 'Completed'
              ? _buildCompletedTrips()
              : _activeTab == 'Rejected'
                  ? _buildRejectedOffers()
                  : _buildCancelledTrips(),
        ),
      ],
    );
  }

  Widget _buildTabButton(BuildContext context, String tabKey) {
    final colors = context.appColors;
    final isActive = _activeTab == tabKey;
    
    String label = '';
    if (tabKey == 'Completed') label = context.tr('history_completed');
    else if (tabKey == 'Rejected') label = context.tr('history_rejected');
    else if (tabKey == 'Cancelled') label = context.tr('history_cancelled');

    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _activeTab = tabKey),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 250),
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: BoxDecoration(
            color: isActive ? colors.primaryAction : colors.pageBackground,
            borderRadius: BorderRadius.circular(12),
            boxShadow: isActive ? AppShadows.light : null,
          ),
          child: Text(
            label,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 13,
              fontWeight: isActive ? FontWeight.w800 : FontWeight.w600,
              color: isActive ? Colors.white : colors.secondaryText,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildCompletedTrips() {
    final tripsAsync = ref.watch(tripHistoryProvider);
    return tripsAsync.when(
      data: (trips) {
        final completed =
            trips.where((t) => t.isCompleted || t.isDelivered).toList();
        return _buildTripCards(completed, isCompleted: true);
      },
      loading: () => _buildLoadingState(),
      error: (error, stack) => _buildErrorState(),
    );
  }

  Widget _buildRejectedOffers() {
    final offersAsync = ref.watch(jobsByStatusProvider('rejected'));
    return offersAsync.when(
      data: (offers) => _buildRejectedCards(offers),
      loading: () => _buildLoadingState(),
      error: (error, stack) => _buildErrorState(),
    );
  }

  Widget _buildCancelledTrips() {
    final tripsAsync = ref.watch(tripHistoryProvider);
    return tripsAsync.when(
      data: (trips) {
        final cancelled = trips.where((t) => t.isCancelled).toList();
        return _buildTripCards(cancelled, isCompleted: false);
      },
      loading: () => _buildLoadingState(),
      error: (error, stack) => _buildErrorState(),
    );
  }

  Widget _buildLoadingState() {
    final colors = context.appColors;
    return Center(
      child: CircularProgressIndicator(color: colors.primaryAction),
    );
  }

  Widget _buildErrorState() {
    final colors = context.appColors;
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(Icons.cloud_off, size: 48, color: colors.outline),
          const SizedBox(height: 12),
          Text(
            context.tr('history_load_error'),
            style: TextStyle(color: colors.secondaryText, fontSize: 16),
          ),
          const SizedBox(height: 8),
          TextButton.icon(
            onPressed: () => ref.invalidate(tripHistoryProvider),
            icon: const Icon(Icons.refresh, size: 18),
            label: Text(context.tr('common_retry')),
          ),
        ],
      ),
    );
  }

  Widget _buildEmptyState(String label) {
    final colors = context.appColors;
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(
            Icons.history_rounded,
            size: 64,
            color: colors.outline,
          ),
          const SizedBox(height: 16),
          Text(
            context.tr('history_no_history').replaceAll('{label}', label),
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

  // ── HELPERS ──

  Future<void> _callPhone(String phone) async {
    final uri = Uri(scheme: 'tel', path: phone);
    if (!await launchUrl(uri)) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('common_could_not_call').replaceAll('{phone}', phone))),
      );
    }
  }

  // ── COMPLETED / CANCELLED TRIP CARDS ──

  Widget _buildTripCards(List<Trip> trips, {required bool isCompleted}) {
    if (trips.isEmpty) {
      return _buildEmptyState(isCompleted ? 'completed' : 'cancelled');
    }

    final colors = context.appColors;

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(tripHistoryProvider);
      },
      child: ListView.separated(
        padding: const EdgeInsets.all(16),
        itemCount: trips.length,
        separatorBuilder: (context, index) => const SizedBox(height: 16),
        itemBuilder: (context, index) {
          final trip = trips[index];
          final dateStr = DateFormatter.formatDate(trip.completedAt ?? trip.createdAt, context);
          final cargoLabel = trip.cargoType ?? trip.cargoDescription;
          final hasCargo = cargoLabel != null && cargoLabel.isNotEmpty;
          
          final pickupText = (trip.pickupLabel != null && trip.pickupCity != null)
              ? '${trip.pickupLabel}, ${trip.pickupCity}'
              : trip.pickupAddress;
          final dropoffText = (trip.dropoffLabel != null && trip.dropoffCity != null)
              ? '${trip.dropoffLabel}, ${trip.dropoffCity}'
              : trip.dropoffAddress;

          return Container(
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              color: colors.surface,
              borderRadius: BorderRadius.circular(32),
              boxShadow: AppShadows.medium,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                  // ── Date + Status badge ──
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        dateStr,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: colors.secondaryText,
                        ),
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: isCompleted
                              ? Colors.green.withValues(alpha: 0.1)
                              : colors.danger.withValues(alpha: 0.1),
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Text(
                          isCompleted ? context.tr('history_completed') : context.tr('history_cancelled'),
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w800,
                            color:
                                isCompleted ? Colors.green[800] : colors.danger,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),

                  // ── Route ──
                  IntrinsicHeight(
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        SizedBox(
                          width: 16,
                          child: Column(
                            children: [
                              const SizedBox(height: 2),
                              Icon(Icons.circle,
                                  size: 12, color: colors.accent),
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
                              Text(
                                pickupText,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: colors.primaryText,
                                ),
                              ),
                              const SizedBox(height: 12),
                              Text(
                                dropoffText,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: colors.primaryText,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),

                  // ── Cargo + weight ──
                  if (hasCargo)
                    Row(
                      children: [
                        Icon(Icons.inventory_2_outlined,
                            size: 14, color: colors.accent),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            cargoLabel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: colors.secondaryText,
                            ),
                          ),
                        ),
                        if (trip.weightKg != null) ...[
                          const SizedBox(width: 12),
                          Text(
                            '${trip.weightKg!.toStringAsFixed(0)} kg',
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: colors.secondaryText,
                            ),
                          ),
                        ],
                      ],
                    ),
                  if (hasCargo) const SizedBox(height: 16),

                  // ── Distance ──
                  if (trip.distanceKm != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 12),
                      child: Row(
                        children: [
                          Icon(Icons.route_outlined,
                              size: 14, color: colors.accent),
                          const SizedBox(width: 8),
                          Text(context.tr('job_request_pickup_to_dropoff'),
                              style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                  color: colors.secondaryText)),
                          const Spacer(),
                          Text(
                            '${trip.distanceKm!.toStringAsFixed(1)} km',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w800,
                              color: colors.primaryText,
                            ),
                          ),
                        ],
                      ),
                    ),

                  // ── Duration ──
                  if (trip.startedAt != null &&
                      trip.completedAt != null)
                    Row(
                      children: [
                        Icon(Icons.access_time_rounded,
                            size: 14, color: colors.accent),
                        const SizedBox(width: 8),
                        Text(context.tr('history_duration'),
                            style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: colors.secondaryText)),
                        const Spacer(),
                        Text(
                          DateFormatter.formatDuration(trip.startedAt!, trip.completedAt!),
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                            color: colors.primaryText,
                          ),
                        ),
                      ],
                    ),
                  const SizedBox(height: 16),

                  // ── Customer row ──
                  if (trip.customerName != null ||
                      trip.customerPhone != null)
                    Row(
                      children: [
                        Icon(Icons.person_outline_rounded,
                            size: 14, color: colors.accent),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            trip.customerName ?? context.tr('history_customer'),
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: colors.primaryText,
                            ),
                          ),
                        ),
                        if (trip.customerPhone != null)
                          GestureDetector(
                            onTap: () => _callPhone(trip.customerPhone!),
                            child: Container(
                              padding: const EdgeInsets.all(8),
                              decoration: BoxDecoration(
                                color: Colors.green.withAlpha(26),
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Icon(
                                Icons.phone_rounded,
                                size: 16,
                                color: Colors.green,
                              ),
                            ),
                          ),
                      ],
                    ),

                  // ── Earnings (completed only) ──
                  if (isCompleted) ...[
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Icon(Icons.monetization_on_outlined,
                            size: 16, color: Colors.green),
                        const SizedBox(width: 6),
                        Text(
                          '${trip.estimatedPrice.toStringAsFixed(0)} ETB',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w900,
                            color: Colors.green[700],
                          ),
                        ),
                      ],
                    ),
                  ],

                  // ── Cancellation context (cancelled only) ──
                  if (!isCompleted) ...[
                    const SizedBox(height: 16),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: colors.danger.withAlpha(26),
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(Icons.cancel_outlined,
                              size: 14, color: colors.danger),
                          const SizedBox(width: 6),
                          Text(
                            context.tr('history_cancelled_at').replaceAll('{date}', DateFormatter.formatDate(trip.completedAt ?? trip.createdAt, context)),
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: colors.danger,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],

                  // ── See Detail button ──
                  const SizedBox(height: 16),
                  Align(
                    alignment: Alignment.centerRight,
                    child: SizedBox(
                      height: 48,
                      child: ElevatedButton(
                        onPressed: () => Navigator.push(
                          context,
                          MaterialPageRoute(
                            builder: (_) => HistoryDetailScreen(trip: trip),
                          ),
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
                          style: TextStyle(
                              fontWeight: FontWeight.w800, fontSize: 14),
                        ),
                      ),
                    ),
                  ),
                ],
              ),
          );
        },
      ),
    );
  }

  // ── REJECTED OFFER CARDS ──

  Widget _buildRejectedCards(List<dynamic> offers) {
    if (offers.isEmpty) {
      return _buildEmptyState('rejected');
    }

    final colors = context.appColors;

    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(jobsByStatusProvider);
      },
      child: ListView.separated(
        padding: const EdgeInsets.all(16),
        itemCount: offers.length,
        separatorBuilder: (_, _) => const SizedBox(height: 16),
        itemBuilder: (context, index) {
          final o = offers[index];
          final shipment = o.shipment;
          final dateStr = DateFormatter.formatDate(o.createdAt as DateTime?, context);

          return Container(
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              color: colors.surface,
              borderRadius: BorderRadius.circular(32),
              boxShadow: AppShadows.medium,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // ── Date + Status badge ──
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      dateStr,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: colors.secondaryText,
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: colors.danger.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Text(
                        context.tr('history_rejected'),
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          color: colors.danger,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 20),

                // ── Route ──
                IntrinsicHeight(
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SizedBox(
                        width: 16,
                        child: Column(
                          children: [
                            const SizedBox(height: 2),
                            Icon(Icons.circle,
                                size: 12, color: colors.accent),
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
                            Text(
                              shipment.composedShortPickupAddress,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w700,
                                color: colors.primaryText,
                              ),
                            ),
                            const SizedBox(height: 12),
                            Text(
                              shipment.composedShortDropoffAddress,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w700,
                                color: colors.primaryText,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // ── Vehicle type + distance ──
                Row(
                  children: [
                    Icon(Icons.local_shipping_outlined,
                        size: 14, color: colors.accent),
                    const SizedBox(width: 8),
                    Text(
                      vehicleTypeLabel(
                        context,
                        shipment.vehicleType,
                        fallbackKey: 'history_vehicle',
                      ),
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: colors.primaryText,
                      ),
                    ),
                    if (shipment.distanceKm != null) ...[
                      const SizedBox(width: 16),
                      Icon(Icons.near_me_outlined,
                          size: 14, color: colors.accent),
                      const SizedBox(width: 6),
                      Text(
                        '${shipment.distanceKm!.toStringAsFixed(1)} km',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: colors.secondaryText,
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 16),

                // ── Cargo + weight tags ──
                Row(
                  children: [
                    Expanded(
                      child: _buildInfoTag(
                        colors,
                        Icons.inventory_2_outlined,
                        context.tr('history_cargo'),
                        shipment.cargoType ??
                            shipment.cargoDescription ??
                            context.tr('history_general'),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: _buildInfoTag(
                        colors,
                        Icons.monitor_weight_outlined,
                        context.tr('job_request_weight'),
                        shipment.weightKg != null
                            ? '${shipment.weightKg!.toStringAsFixed(1)}T'
                            : '',
                      ),
                    ),
                  ],
                ),

                // ── Customer row ──
                if (shipment.customerName != null ||
                    shipment.customerPhone != null) ...[
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Icon(Icons.person_outline_rounded,
                          size: 14, color: colors.accent),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          shipment.customerName ?? context.tr('history_customer'),
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: colors.primaryText,
                          ),
                        ),
                      ),
                      if (shipment.customerPhone != null)
                        GestureDetector(
                          onTap: () => _callPhone(shipment.customerPhone!),
                          child: Container(
                            padding: const EdgeInsets.all(8),
                            decoration: BoxDecoration(
                              color: Colors.green.withAlpha(26),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Icon(
                              Icons.phone_rounded,
                              size: 16,
                              color: Colors.green,
                            ),
                          ),
                        ),
                    ],
                  ),
                ],

                // ── See Detail button ──
                const SizedBox(height: 16),
                Align(
                  alignment: Alignment.centerRight,
                  child: SizedBox(
                    height: 48,
                    child: ElevatedButton(
                      onPressed: () => Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => HistoryDetailScreen(offer: o),
                        ),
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
                        style: TextStyle(
                            fontWeight: FontWeight.w800, fontSize: 14),
                      ),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  // ── SHARED WIDGETS ──

  Widget _buildInfoTag(
    AppSemanticColors colors,
    IconData icon,
    String label,
    String value,
  ) {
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

}
