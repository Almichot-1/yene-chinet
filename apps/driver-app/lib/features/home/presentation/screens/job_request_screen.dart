import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/api_exceptions.dart';
import '../../../../core/app_routes.dart';
import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/utils/vehicle_labels.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../models/shipment_offer.dart';
import '../../models/trip.dart';
import '../../providers/job_provider.dart';
import '../../providers/trip_provider.dart';
import '../../../../core/providers/location_provider.dart';
import '../widgets/shipper_info_card.dart';

class JobRequestScreen extends ConsumerWidget {
  final String? offerId;
  final String? tripId;

  const JobRequestScreen({super.key, this.offerId, this.tripId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;

    if (offerId != null) {
      final offerAsync = ref.watch(offerDetailProvider(offerId!));
      return offerAsync.when(
        data: (offer) => _buildScreen(context, ref, colors, offer: offer),
        loading: () => _buildScaffold(
          context,
          colors,
          body: Center(
            child: CircularProgressIndicator(color: colors.primaryAction),
          ),
        ),
        error: (error, _) => _buildScaffold(
          context,
          colors,
          body: Center(
            child: Text(
              context.tr('job_request_load_error'),
              style: TextStyle(color: colors.danger),
            ),
          ),
        ),
      );
    }

    if (tripId != null) {
      final tripAsync = ref.watch(tripDetailProvider(tripId!));
      return tripAsync.when(
        data: (trip) => _buildScreen(context, ref, colors, trip: trip),
        loading: () => _buildScaffold(
          context,
          colors,
          body: Center(
            child: CircularProgressIndicator(color: colors.primaryAction),
          ),
        ),
        error: (error, _) => _buildScaffold(
          context,
          colors,
          body: Center(
            child: Text(
              context.tr('job_request_load_error'),
              style: TextStyle(color: colors.danger),
            ),
          ),
        ),
      );
    }

    // No offerId or tripId passed — show illustrative hardcoded UI as fallback
    return _buildScreen(context, ref, colors);
  }

  Scaffold _buildScaffold(
    BuildContext context,
    AppSemanticColors colors, {
    required Widget body,
  }) {
    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(child: PageHeader(titleKey: 'job_request_title')),
          Expanded(child: SafeArea(top: false, child: body)),
        ],
      ),
    );
  }

  Widget _buildScreen(
    BuildContext context,
    WidgetRef ref,
    AppSemanticColors colors, {
    ShipmentOffer? offer,
    Trip? trip,
  }) {
    // Watch the driver's current GPS position for real distance-to-pickup.
    final driverLocAsync = ref.watch(driverLocationProvider);
    final driverPos = driverLocAsync.asData?.value;

    ShipmentOffer? effectiveOffer;
    if (offer != null) {
      effectiveOffer = offer;
    } else if (trip != null) {
      effectiveOffer = ShipmentOffer(
        id: trip.id,
        shipmentId: trip.shipmentId,
        driverId: trip.driverId,
        status: trip.status,
        createdAt: trip.createdAt,
        tripId: trip.id,
        shipment: ShipmentDetails(
          id: trip.shipmentId,
          status: trip.status,
          pickupLocation: trip.pickupAddress,
          dropoffLocation: trip.dropoffAddress,
          pickupLat: trip.pickupLat,
          pickupLng: trip.pickupLng,
          dropoffLat: trip.dropoffLat,
          dropoffLng: trip.dropoffLng,
          cargoDescription: trip.cargoDescription,
          scheduleType:
              trip.scheduleType ?? (trip.isScheduled ? 'scheduled' : 'instant'),
          cargoType: trip.cargoType,
          cargoPhotos: trip.cargoPhotos,
          weightKg: trip.weightKg,
          vehicleType: trip.vehicleType,
          estimatedPrice: trip.estimatedPrice,
          customerName: trip.customerName,
          customerPhone: trip.customerPhone,
          pickupTime: trip.scheduledPickupAt ?? trip.scheduledAt,
          distanceKm: trip.distanceKm,
          pickupLabel: trip.pickupLabel,
          pickupAddressLine1: trip.pickupAddressLine1,
          pickupAddressLine2: trip.pickupAddressLine2,
          pickupCity: trip.pickupCity,
          pickupRegion: trip.pickupRegion,
          dropoffLabel: trip.dropoffLabel,
          dropoffAddressLine1: trip.dropoffAddressLine1,
          dropoffAddressLine2: trip.dropoffAddressLine2,
          dropoffCity: trip.dropoffCity,
          dropoffRegion: trip.dropoffRegion,
        ),
      );
    } else {
      // If no offer or trip is provided, build a mock ShipmentOffer with full detail
      // data so the UI can be previewed with the same rendering code.
      effectiveOffer = ShipmentOffer(
        id: 'mock-offer-1',
        shipmentId: 'mock-shipment-1',
        driverId: 'mock-driver-1',
        status: 'pending',
        shipment: const ShipmentDetails(
          id: 'mock-shipment-1',
          status: 'pending',
          pickupLocation: 'Bole, Addis Ababa',
          dropoffLocation: 'Kaliti',
          pickupLat: 9.03,
          pickupLng: 38.74,
          dropoffLat: 8.98,
          dropoffLng: 38.75,
          cargoType: 'Construction Materials',
          cargoPhotos: [],
          cargoDescription:
              'Fragile boxed construction materials — handle with care',
          weightKg: 5000,
          vehicleType: 'Heavy Truck',
          estimatedPrice: 4200,
          customerName: 'Abel Tesfaye',
          customerPhone: '+251911234567',
          pickupLabel: 'Bole Industrial Park',
          pickupAddressLine1: 'Bole Road, Gate 3',
          pickupAddressLine2: 'Near Edna Mall',
          pickupCity: 'Addis Ababa',
          pickupRegion: 'Addis Ababa',
          dropoffLabel: 'Kaliti Market Area',
          dropoffAddressLine1: 'Kaliti Main Road, Warehouse 7',
          dropoffCity: 'Addis Ababa',
          dropoffRegion: 'Addis Ababa',
        ),
        createdAt: DateTime.now(),
      );
    }

    final price = effectiveOffer.shipment.estimatedPrice.toStringAsFixed(0);
    // "Distance to pickup": prefer live GPS, then the offer's own
    // driver→pickup distance (offer.distanceMeters). Never use
    // shipment.distanceKm — that is the pickup→dropoff route distance.
    final driverToPickupMeters = effectiveOffer.distanceMeters;
    final rawPickupDist =
        effectiveOffer.shipment.distanceToPickupKm(
          driverPos?.latitude,
          driverPos?.longitude,
        ) ??
        (driverToPickupMeters != null ? driverToPickupMeters / 1000.0 : null);
    final distance = rawPickupDist != null
        ? '${rawPickupDist.toStringAsFixed(1)} km'
        : '—';
    final routeKm =
        effectiveOffer.shipment.distanceKm ??
        effectiveOffer.shipment.routeDistanceKm;
    final routeDistance = routeKm != null
        ? '${routeKm.toStringAsFixed(1)} km'
        : null;
    final pickup = effectiveOffer.shipment.composedPickupAddress;
    final dropoff = effectiveOffer.shipment.composedDropoffAddress;
    final cargoType =
        effectiveOffer.shipment.cargoType ??
        effectiveOffer.shipment.cargoDescription ??
        'General';
    final cargoDescription = effectiveOffer.shipment.cargoDescription;
    final weight = effectiveOffer.shipment.weightKg != null
        ? (effectiveOffer.shipment.weightKg! >= 1000
            ? '${(effectiveOffer.shipment.weightKg! / 1000).toStringAsFixed(1)} Tons'
            : '${effectiveOffer.shipment.weightKg!.toStringAsFixed(0)} kg')
        : '--';
    final shipperName = effectiveOffer.shipment.customerName ?? '';
    final shipperPhone = effectiveOffer.shipment.customerPhone ?? '';
    final vehicleType = effectiveOffer.shipment.vehicleCategoryName ??
        vehicleTypeLabel(context, effectiveOffer.shipment.vehicleType);
    final pickupTime = effectiveOffer.shipment.pickupTime;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(child: PageHeader(titleKey: 'job_request_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: Column(
                children: [
                  // Scrollable detail content
                  Expanded(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.fromLTRB(16, 16, 16, 16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          // ── Merged shipment details card ─────────────────────
                          _buildShipmentDetailsCard(
                            context: context,
                            colors: colors,
                            price: price,
                            distance: distance,
                            routeDistance: routeDistance,
                            vehicleType: vehicleType,
                            pickup: pickup,
                            dropoff: dropoff,
                            offer: effectiveOffer,
                            cargoType: cargoType,
                            weight: weight,
                            cargoDescription: cargoDescription,
                            pickupTime: pickupTime,
                          ),
                          const SizedBox(height: 24),
                          // ── Shipper info (simplified, at bottom) ──────────────
                          ShipperInfoCard(
                            shipperName: shipperName,
                            shipperPhone: shipperPhone,
                          ),
                          const SizedBox(height: 8),
                        ],
                      ),
                    ),
                  ),
                  // ── Sticky bottom action bar ──────────────────────────────
                  _buildBottomBar(
                    context,
                    colors,
                    offerId,
                    effectiveOffer,
                    ref,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildBreakdownSection(
    BuildContext context,
    AppSemanticColors colors,
    Map<String, dynamic> breakdown,
  ) {
    double amount(String key) => (breakdown[key] as num?)?.toDouble() ?? 0;

    final rawItems = breakdown['items'];
    final itemsTotal = rawItems is List
        ? rawItems.fold<double>(0, (sum, entry) {
            final value = entry is Map ? entry['lineTotal'] : null;
            return sum + ((value as num?)?.toDouble() ?? 0);
          })
        : 0.0;

    final rows = <MapEntry<String, double>>[
      if (amount('base') != 0)
        MapEntry(context.tr('job_request_breakdown_base'), amount('base')),
      if (amount('distance') != 0)
        MapEntry(context.tr('job_request_breakdown_distance'), amount('distance')),
      if (itemsTotal != 0)
        MapEntry(context.tr('job_request_breakdown_items'), itemsTotal),
      if (amount('services') != 0)
        MapEntry(context.tr('job_request_breakdown_services'), amount('services')),
      if (amount('adjustments') != 0)
        MapEntry(context.tr('job_request_breakdown_adjustments'), amount('adjustments')),
      if (amount('seasonal') != 0)
        MapEntry(context.tr('job_request_breakdown_seasonal'), amount('seasonal')),
      if (amount('discounts') != 0)
        MapEntry(context.tr('job_request_breakdown_discounts'), -amount('discounts')),
      if (amount('subtotal') != 0)
        MapEntry(context.tr('job_request_breakdown_subtotal'), amount('subtotal')),
      if (amount('vat') != 0)
        MapEntry(context.tr('job_request_breakdown_vat'), amount('vat')),
      if (amount('platformFee') != 0)
        MapEntry(context.tr('job_request_breakdown_platform_fee'), amount('platformFee')),
    ];

    Widget row(String label, double value, {bool bold = false}) => Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: bold ? FontWeight.w700 : FontWeight.w400,
                  color: bold ? colors.primaryText : colors.secondaryText,
                ),
              ),
              Text(
                value.toStringAsFixed(0),
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: bold ? FontWeight.w800 : FontWeight.w600,
                  color: colors.primaryText,
                ),
              ),
            ],
          ),
        );

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.pageBackground,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: colors.outline.withValues(alpha: 0.3)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            context.tr('job_request_breakdown_title'),
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              color: colors.secondaryText,
              letterSpacing: 0.4,
            ),
          ),
          const SizedBox(height: 8),
          ...rows.map((entry) => row(entry.key, entry.value)),
          const SizedBox(height: 6),
          Divider(height: 1, color: colors.outline.withValues(alpha: 0.3)),
          const SizedBox(height: 6),
          row(context.tr('job_request_breakdown_total'), amount('total'), bold: true),
        ],
      ),
    );
  }

  // ─── Merged Shipment Details Card ─────────────────────────────────
  /// Combines earnings, truck type, route, pickup time, cargo, and
  /// notes into a single card with clear internal hierarchy.
  Widget _buildShipmentDetailsCard({
    required BuildContext context,
    required AppSemanticColors colors,
    required String price,
    required String distance,
    required String? routeDistance,
    required String vehicleType,
    required String pickup,
    required String dropoff,
    required ShipmentOffer? offer,
    required String cargoType,
    required String weight,
    required String? cargoDescription,
    required DateTime? pickupTime,
  }) {
    final details = offer?.shipment;
    final cargoPhotos = details?.cargoPhotos ?? [];
    final breakdown = details?.breakdown;
    final divider = Container(
      height: 1,
      color: colors.outline.withValues(alpha: 0.35),
    );

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
        boxShadow: AppShadows.light,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // ── 1. Earnings hero ────────────────────────────────────────
          Text(
            context.tr('job_request_estimated_earnings'),
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              color: colors.secondaryText,
              letterSpacing: 0.5,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(
                price,
                style: TextStyle(
                  fontSize: 32,
                  fontWeight: FontWeight.w900,
                  color: colors.primaryText,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                'ETB',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: colors.secondaryText,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          // ── Server-rendered price breakdown ────────────────────────
          if (breakdown != null && breakdown.isNotEmpty) ...[
            _buildBreakdownSection(context, colors, breakdown),
            const SizedBox(height: 12),
          ],
          // Truck type
          Row(
            children: [
              Icon(
                Icons.local_shipping_outlined,
                size: 14,
                color: colors.secondaryText,
              ),
              const SizedBox(width: 6),
              Text(
                '${context.tr('jobs_truck_type')}: $vehicleType',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: colors.primaryText,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          // Distances
          // ── Driver-to-pickup distance ────────────────────────────────
          Row(
            children: [
              Icon(Icons.near_me_outlined, size: 14, color: colors.accent),
              const SizedBox(width: 8),
              Text(
                context.tr('jobs_distance_to_pickup'),
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: colors.secondaryText,
                ),
              ),
              const Spacer(),
              Text(
                distance,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  color: colors.primaryText,
                ),
              ),
            ],
          ),
          // ── Pickup-to-destination route distance ──────────────────────
          if (routeDistance != null)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Row(
                children: [
                  Icon(Icons.route_outlined, size: 14, color: colors.accent),
                  const SizedBox(width: 8),
                  Text(
                    context.tr('job_request_pickup_to_dropoff'),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: colors.secondaryText,
                    ),
                  ),
                  const Spacer(),
                  Text(
                    routeDistance,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: colors.primaryText,
                    ),
                  ),
                ],
              ),
            ),

          // ── Divider ────────────────────────────────────────────────
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 20),
            child: divider,
          ),

          // ── 2. Route: Pickup → Dropoff ─────────────────────────────
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Left gutter: pickup dot → connector → destination pin
                SizedBox(
                  width: 18,
                  child: Column(
                    children: [
                      SizedBox(height: (18 - 14) / 2), // 2px vertical align
                      Icon(Icons.circle, size: 14, color: colors.accent),
                      Expanded(
                        child: Center(
                          child: Container(width: 2, color: colors.outline),
                        ),
                      ),
                      Icon(
                        Icons.location_on_rounded,
                        size: 18,
                        color: colors.danger,
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 16),
                // Right column: addresses
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      SizedBox(height: (18 - 14) / 2),
                      Text(
                        context.tr('job_request_pickup_label'),
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w800,
                          color: colors.secondaryText,
                        ),
                      ),
                      _buildLocationAddress(
                        colors,
                        pickup,
                        details?.pickupLabel,
                        details?.pickupAddressLine1,
                        details?.pickupAddressLine2,
                        details?.pickupCity,
                        details?.pickupRegion,
                      ),
                      const SizedBox(height: 24),
                      Text(
                        context.tr('job_request_destination_label'),
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w800,
                          color: colors.secondaryText,
                        ),
                      ),
                      _buildLocationAddress(
                        colors,
                        dropoff,
                        details?.dropoffLabel,
                        details?.dropoffAddressLine1,
                        details?.dropoffAddressLine2,
                        details?.dropoffCity,
                        details?.dropoffRegion,
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),

          // ── 3. Pickup time ─────────────────────────────────────────
          if (pickupTime != null) ...[
            const SizedBox(height: 20),
            Row(
              children: [
                Icon(Icons.schedule_outlined, size: 26, color: colors.accent),
                const SizedBox(width: 8),
                Text(
                  context.tr('job_request_pickup_time'),
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                    color: colors.secondaryText,
                  ),
                ),
                const SizedBox(width: 12),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 6,
                  ),
                  decoration: BoxDecoration(
                    color: colors.selectedSurface.withValues(alpha: 0.4),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    _formatPickupTime(context, pickupTime),
                    style: TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w800,
                      color: colors.primaryAction,
                    ),
                  ),
                ),
              ],
            ),
          ],

          // ── Divider ────────────────────────────────────────────────
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 20),
            child: divider,
          ),

          // ── 4. Cargo type + weight side-by-side ────────────────────
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          Icons.inventory_2_outlined,
                          size: 14,
                          color: colors.accent,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          context.tr('job_request_cargo_type'),
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: colors.secondaryText,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      cargoType,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: colors.primaryText,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          Icons.monitor_weight_outlined,
                          size: 14,
                          color: colors.accent,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          context.tr('job_request_weight'),
                          style: TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: colors.secondaryText,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      weight,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: colors.primaryText,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),

          // ── 5. Cargo notes (if any) ────────────────────────────────
          if (cargoDescription != null && cargoDescription.isNotEmpty) ...[
            const SizedBox(height: 16),
            Row(
              children: [
                Icon(
                  Icons.notes_rounded,
                  size: 14,
                  color: colors.secondaryText,
                ),
                const SizedBox(width: 6),
                Text(
                  context.tr('job_request_notes'),
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: colors.secondaryText,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              cargoDescription,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
                color: colors.primaryText,
                height: 1.4,
              ),
            ),
          ],

          // ── 6. Cargo photos ─────────────────────────────────────────
          if (cargoPhotos.isNotEmpty) ...[
            const SizedBox(height: 16),
            Row(
              children: [
                Icon(
                  Icons.photo_library_outlined,
                  size: 14,
                  color: colors.secondaryText,
                ),
                const SizedBox(width: 6),
                Text(
                  context.tr('job_request_photos'),
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: colors.secondaryText,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            SizedBox(
              height: 100,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: cargoPhotos.length,
                separatorBuilder: (context, index) => const SizedBox(width: 12),
                itemBuilder: (context, index) {
                  final photoUrl = cargoPhotos[index];
                  return GestureDetector(
                    onTap: () => _viewCargoPhoto(context, photoUrl),
                    child: Container(
                      width: 100,
                      height: 100,
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: colors.outline.withValues(alpha: 0.5),
                        ),
                      ),
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(11),
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            Image.network(
                              photoUrl,
                              fit: BoxFit.cover,
                              errorBuilder: (context, error, stackTrace) => Container(
                                color: colors.outline,
                                child: Icon(
                                  Icons.broken_image_rounded,
                                  color: colors.secondaryText,
                                ),
                              ),
                            ),
                            Positioned(
                              right: 6,
                              bottom: 6,
                              child: Container(
                                padding: const EdgeInsets.all(4),
                                decoration: BoxDecoration(
                                  color: Colors.black.withValues(alpha: 0.5),
                                  shape: BoxShape.circle,
                                ),
                                child: const Icon(
                                  Icons.fullscreen_rounded,
                                  size: 14,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ],
      ),
    );
  }

  void _viewCargoPhoto(BuildContext context, String imageUrl) {
    if (imageUrl.isEmpty) return;

    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.transparent,
        insetPadding: const EdgeInsets.all(16),
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTap: () => Navigator.of(ctx).pop(),
          child: Stack(
            alignment: Alignment.center,
            children: [
              GestureDetector(
                onTap: () {},
                child: InteractiveViewer(
                  clipBehavior: Clip.none,
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(16),
                    child: Image.network(
                      imageUrl,
                      fit: BoxFit.contain,
                      errorBuilder: (context, error, stackTrace) => const Center(
                        child: Icon(Icons.error_outline, size: 48, color: Colors.white),
                      ),
                    ),
                  ),
                ),
              ),
              Positioned(
                top: 0,
                right: 0,
                child: IconButton(
                  icon: const Icon(Icons.close, color: Colors.white, size: 30),
                  onPressed: () => Navigator.of(ctx).pop(),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// Formats a [DateTime] as a relative day label + 12-hour time.
  /// Example: "Today, 2:30 PM" or "Tomorrow, 8:00 AM"
  String _formatPickupTime(BuildContext context, DateTime time) {
    final localTime = time.toLocal();
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final pDate = DateTime(localTime.year, localTime.month, localTime.day);

    final hour12 = localTime.hour % 12 == 0 ? 12 : localTime.hour % 12;
    final minute = localTime.minute.toString().padLeft(2, '0');
    final period = localTime.hour >= 12 ? 'PM' : 'AM';
    final timeStr = '$hour12:$minute $period';

    String dayLabel;
    if (pDate == today) {
      dayLabel = context.tr('common_today');
    } else if (pDate == today.add(const Duration(days: 1))) {
      dayLabel = context.tr('common_tomorrow');
    } else {
      final monthKeys = [
        'month_jan',
        'month_feb',
        'month_mar',
        'month_apr',
        'month_may',
        'month_jun',
        'month_jul',
        'month_aug',
        'month_sep',
        'month_oct',
        'month_nov',
        'month_dec',
      ];
      final monthStr = context.tr(monthKeys[localTime.month - 1]);
      dayLabel = '$monthStr ${localTime.day}';
    }

    return '$dayLabel, $timeStr';
  }

  /// Renders the full location address from available detail fields.
  /// If detail fields are present (label, addressLine1, etc.), they are
  /// shown line-by-line. Otherwise falls back to the composed string.
  Widget _buildLocationAddress(
    AppSemanticColors colors,
    String composed,
    String? label,
    String? addr1,
    String? addr2,
    String? city,
    String? region,
  ) {
    final hasDetails =
        (label != null && label.isNotEmpty) ||
        (addr1 != null && addr1.isNotEmpty) ||
        (addr2 != null && addr2.isNotEmpty) ||
        (city != null && city.isNotEmpty);

    if (!hasDetails) {
      return Padding(
        padding: const EdgeInsets.only(top: 2),
        child: Text(
          composed,
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w700,
            color: colors.primaryText,
          ),
        ),
      );
    }

    return Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (label != null && label.isNotEmpty)
            Text(
              label,
              style: TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w800,
                color: colors.primaryText,
              ),
            ),
          if (addr1 != null && addr1.isNotEmpty)
            Text(
              addr1,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: colors.primaryText,
              ),
            ),
          if (addr2 != null && addr2.isNotEmpty)
            Text(
              addr2,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
                color: colors.secondaryText,
              ),
            ),
          if (city != null && city.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                region != null && region != city ? '$city, $region' : city,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: colors.secondaryText,
                ),
              ),
            ),
        ],
      ),
    );
  }

  // ─── Sticky bottom action bar ────────────────────────────────────
  Widget _buildBottomBar(
    BuildContext context,
    AppSemanticColors colors,
    String? offerId,
    ShipmentOffer? offer,
    WidgetRef ref,
  ) {
    // For already-accepted or scheduled offers, show trip context instead of accept/reject
    if (offer != null &&
        (offer.isAccepted ||
            offer.status == 'scheduled' ||
            offer.status == 'assigned')) {
      return Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        decoration: BoxDecoration(
          color: colors.pageBackground,
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.06),
              blurRadius: 8,
              offset: const Offset(0, -2),
            ),
          ],
        ),
        child: Row(
          children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: Colors.green.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(20),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.check_circle_rounded,
                    size: 16,
                    color: Colors.green[700],
                  ),
                  const SizedBox(width: 6),
                  Text(
                    offer.shipment.scheduleType == 'scheduled' ||
                            offer.status == 'scheduled'
                        ? context.tr('job_request_scheduled')
                        : context.tr('job_request_job_accepted'),
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: Colors.green[700],
                    ),
                  ),
                ],
              ),
            ),
            const Spacer(),
            TextButton(
              onPressed: () => Navigator.pop(context),
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(
                  horizontal: 20,
                  vertical: 12,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              child: Text(
                context.tr('job_request_go_back'),
                style: TextStyle(
                  fontWeight: FontWeight.w700,
                  color: colors.primaryAction,
                ),
              ),
            ),
          ],
        ),
      );
    }

    // Default: accept/reject buttons for pending offers
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
      decoration: BoxDecoration(
        color: colors.pageBackground,
        boxShadow: [
          BoxShadow(
            color: Colors.black.withValues(alpha: 0.06),
            blurRadius: 8,
            offset: const Offset(0, -2),
          ),
        ],
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () async {
                    if (offerId != null) {
                      final notifier = ref.read(jobOfferListProvider.notifier);
                      try {
                        await notifier.rejectOffer(offerId);
                      } catch (e) {
                        if (!context.mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              context.tr('job_request_failed_to_reject'),
                            ),
                          ),
                        );
                        return;
                      }
                    }
                    if (!context.mounted) return;
                    Navigator.pop(context);
                  },
                  icon: const Icon(Icons.close_rounded, size: 20),
                  label: Text(
                    context.tr('job_request_reject'),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: colors.secondaryText,
                    side: BorderSide(color: colors.outline),
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                flex: 2,
                child: ElevatedButton.icon(
                  onPressed: () async {
                    if (offerId == null) {
                      if (!context.mounted) return;
                      Navigator.pop(context);
                      return;
                    }
                    final offer = await ref.read(
                      offerDetailProvider(offerId).future,
                    );
                    if (offer?.shipment.scheduleType == 'scheduled') {
                      final accepted = await showDialog<bool>(
                        context: context,
                        builder: (ctx) => AlertDialog(
                          title: Text(
                            context.tr('job_request_scheduled_pickup_title'),
                          ),
                          content: Text(
                            context
                                .tr('job_request_scheduled_pickup_desc')
                                .replaceAll(
                                  '{time}',
                                  (offer!.shipment.pickupTime ?? "a future time")
                                      .toString(),
                                ),
                          ),
                          actions: [
                            TextButton(
                              onPressed: () => Navigator.pop(ctx, false),
                              child: Text(context.tr('job_request_decline')),
                            ),
                            ElevatedButton(
                              onPressed: () => Navigator.pop(ctx, true),
                              child: Text(
                                context.tr('job_request_accept_ill_be_there'),
                              ),
                            ),
                          ],
                        ),
                      );
                      if (accepted != true) return;
                    }
                    final isScheduled = offer?.shipment.scheduleType == 'scheduled';
                    final notifier = ref.read(jobOfferListProvider.notifier);
                    try {
                      final tripId = await notifier.acceptOffer(offerId);
                      if (!context.mounted) return;
                      if (isScheduled) {
                        ref.invalidate(scheduledJobsProvider);
                        Navigator.pop(context);
                      } else {
                        Navigator.pushReplacementNamed(
                          context,
                          AppRoutes.tracking,
                          arguments: {'tripId': tripId},
                        );
                      }
                    } catch (e) {
                      if (!context.mounted) return;
                      String messageText;
                      if (e is NetworkException) {
                        messageText =
                            context.tr('job_request_network_error');
                      } else if (e is ConflictException &&
                          e.message.toLowerCase().contains('expired')) {
                        messageText = context.tr('job_request_offer_expired');
                      } else if (e is ConflictException) {
                        messageText = context.tr('job_request_job_taken');
                      } else if (e is NotFoundException) {
                        messageText = context.tr('job_request_offer_expired');
                      } else if (e is ApiException && e.message.isNotEmpty) {
                        messageText = e.message;
                      } else {
                        final raw = e.toString().replaceFirst('Exception: ', '').trim();
                        messageText = raw.isNotEmpty ? raw : context.tr('job_request_failed_to_accept');
                      }
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(
                          content: Text(messageText),
                          backgroundColor: colors.danger,
                        ),
                      );
                    }
                  },
                  icon: const Icon(Icons.check_rounded, size: 20),
                  label: Text(
                    context.tr('job_request_accept_job'),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: colors.primaryAction,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                    elevation: 0,
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

}
