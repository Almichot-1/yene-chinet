import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../models/booking.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/safe_tr.dart';
import '../../../../core/network_error_mapper.dart';
import '../../data/shipment_repository.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/price_row.dart';
import '../../models/shipment_flow_step.dart';
import '../widgets/shipment_stepper.dart';

class PriceEstimationScreen extends ConsumerStatefulWidget {
  const PriceEstimationScreen({super.key, this.requestData});

  final Map<String, dynamic>? requestData;

  @override
  ConsumerState<PriceEstimationScreen> createState() =>
      _PriceEstimationScreenState();
}

class _PriceEstimationScreenState extends ConsumerState<PriceEstimationScreen> {
  bool _isSubmitting = false;
  bool _isLoadingEstimate = true;
  Map<String, dynamic>? _estimate;
  String? _estimateError;

  bool get _isCapacityExceeded => _estimate?['status'] == 'CAPACITY_EXCEEDED';
  bool get _isBelowMinimum => _estimate?['status'] == 'CAPACITY_BELOW_MINIMUM';
  bool get _isManualReview => _estimate?['status'] == 'MANUAL_REVIEW';

  @override
  void initState() {
    super.initState();
    _fetchEstimate();
  }

  Future<void> _fetchEstimate() async {
    final payload = widget.requestData;
    if (payload == null) {
      setState(() {
        _isLoadingEstimate = false;
        _estimateError = 'No request data available';
      });
      return;
    }
    setState(() {
      _isLoadingEstimate = true;
      _estimateError = null;
    });
    try {
      final authNotifier = ref.read(authProvider.notifier);
      final accessToken = await authNotifier.getValidAccessToken();
      final repository = ref.read(shipmentRepositoryProvider);

      final items = payload['items'];
      final hasItems = items is List && items.isNotEmpty;
      final rawDistance = payload['distanceKm'];
      final distanceKm = (rawDistance is num) ? rawDistance.toDouble() : 0.0;

      Map<String, dynamic> result;
      if (hasItems) {
        final quotePayload = <String, dynamic>{
          'distanceKm': distanceKm,
          'items': items,
          'fragile': payload['fragile'] == true,
          'requiresLiftgate': payload['requiresLiftgate'] == true,
          'seasonal': payload['seasonal'] == true,
        };
        final vCat = payload['vehicleCategory']?.toString().trim();
        if (vCat != null && vCat.isNotEmpty) {
          quotePayload['vehicleCategory'] = vCat;
        }
        final tType = payload['truckType']?.toString().trim();
        if (tType != null && tType.isNotEmpty) {
          quotePayload['truckType'] = tType;
        }
        if (payload['services'] != null) {
          quotePayload['services'] = payload['services'];
        }
        final rCond = payload['roadCondition']?.toString().trim();
        if (rCond != null && rCond.isNotEmpty) {
          quotePayload['roadCondition'] = rCond;
        }
        if (payload['discount'] != null && payload['discount'] is num) {
          quotePayload['discount'] = payload['discount'];
        }
        if (payload['vehicleCapacityKg'] != null &&
            payload['vehicleCapacityKg'] is num) {
          quotePayload['vehicleCapacityKg'] = payload['vehicleCapacityKg'];
        }
        if (payload['vehicleCapacityM3'] != null &&
            payload['vehicleCapacityM3'] is num) {
          quotePayload['vehicleCapacityM3'] = payload['vehicleCapacityM3'];
        }

        result = await repository.getPricingQuote(payload: quotePayload);
        // Normalize quote response into legacy-shaped estimate map.
        final breakdown = result['breakdown'] as Map<String, dynamic>?;
        result = <String, dynamic>{
          ...result,
          'breakdown': breakdown,
          'baseFreight': breakdown?['base'],
          'distance': breakdown?['distance'],
          'itemsTotal': breakdown?['items'] is List
              ? (breakdown!['items'] as List).fold<double>(
                  0,
                  (s, e) =>
                      s +
                      ((e is Map && e['lineTotal'] is num)
                          ? (e['lineTotal'] as num).toDouble()
                          : 0),
                )
              : null,
          'services': breakdown?['services'],
          'adjustments': breakdown?['adjustments'],
          'seasonal': breakdown?['seasonal'],
          'discounts': breakdown?['discounts'],
          'subtotal': breakdown?['subtotal'],
          'taxesSurcharges': breakdown?['vat'],
          'serviceFee': breakdown?['platformFee'],
          'total': breakdown?['total'],
          'currency': result['currency'] ?? 'ETB',
          'minimumApplied': breakdown?['minimumApplied'] == true,
          'status': result['status'],
          'capacity': result['capacity'],
        };
      } else {
        result = await repository.getPriceEstimate(
          accessToken: accessToken,
          payload: {
            'weightKg': payload['weightKg'],
            'volumeM3': payload['volumeM3'],
            'fragile': payload['fragile'] == true,
            'requiresLiftgate': payload['requiresLiftgate'] == true,
          },
        );
      }
      if (!mounted) return;
      setState(() {
        _estimate = result;
        _isLoadingEstimate = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoadingEstimate = false;
        _estimateError = NetworkErrorMapper.message(e);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final requestData = widget.requestData;
    final pickup = requestData?['pickup'] as Map<String, dynamic>?;
    final destination = requestData?['destination'] as Map<String, dynamic>?;
    final cargoType = requestData?['cargoType']?.toString() ?? '20ft Container';
    final cargoDescription =
        requestData?['cargoDescription']?.toString() ?? 'Fragile items';
    final weightKg = requestData?['weightKg']?.toString() ?? '3,000';
    final volumeM3 = requestData?['volumeM3']?.toString() ?? '8.5';
    final fragile = requestData?['fragile'] == true;
    final requiresLiftgate = requestData?['requiresLiftgate'] == true;
    final deliveryUrgency =
        requestData?['deliveryUrgency']?.toString() ?? 'urgent';
    final pickupSchedule = requestData?['pickupSchedule']?.toString() ?? '';
    final pickupScheduleIso =
        requestData?['pickupScheduleIso']?.toString() ?? '';
    final appColors = context.appColors;

    final pickupLabel = pickup?['label']?.toString() ?? 'Bole Industrial Park';
    final pickupAddress = pickup?['city']?.toString() ?? '';
    final destinationLabel =
        destination?['label']?.toString() ?? 'Adama Cargo Terminal';
    final destinationAddress = destination?['city']?.toString() ?? '';
    final rawDistanceKm = requestData?['distanceKm'];
    final distanceKm = (rawDistanceKm is num) ? rawDistanceKm.toDouble() : 0.0;
    final distanceDisplay = distanceKm > 0
        ? '${distanceKm.toStringAsFixed(1)} km'
        : '--';

    final booking = _buildBooking(
      pickupLabel: pickupLabel,
      pickupAddress: pickupAddress,
      destinationLabel: destinationLabel,
      destinationAddress: destinationAddress,
      cargoType: cargoType,
      cargoDescription: cargoDescription,
      weightKg: weightKg,
      distanceDisplay: distanceDisplay,
    );

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            const BrandedHeader(
              child: PageHeader(titleKey: 'price.estimate.pageTitle'),
            ),
            // ── Sticky stepper ─────────────────────────────────────────────
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 8),
              child: ShipmentStepper(
                currentStep: ShipmentFlowStep.priceEstimation,
              ),
            ),
            // ── Scrollable content ─────────────────────────────────────────
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      context.tr('price.estimate.title'),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 24,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 20),
                    _buildSummaryCard(
                      pickupLabel: pickupLabel,
                      pickupAddress: pickupAddress,
                      destinationLabel: destinationLabel,
                      destinationAddress: destinationAddress,
                      distanceDisplay: distanceDisplay,
                      cargoType: cargoType,
                      cargoDescription: cargoDescription,
                      weightKg: weightKg,
                      volumeM3: volumeM3,
                      fragile: fragile,
                      requiresLiftgate: requiresLiftgate,
                      deliveryUrgency: deliveryUrgency,
                      pickupSchedule: pickupSchedule,
                    ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 18),
              child: Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => Navigator.maybePop(context),
                      icon: const Icon(Icons.edit_outlined, color: Colors.grey),
                      label: Text(
                        context.tr('price.estimate.editRequest'),
                        style: const TextStyle(
                          color: Colors.grey,
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.grey,
                        side: const BorderSide(color: Colors.grey),
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed:
                          (_isSubmitting ||
                              _isCapacityExceeded ||
                              _isBelowMinimum)
                          ? null
                          : () => _submitShipmentRequest(
                              baseBooking: booking,
                              pickup: pickup,
                              destination: destination,
                              cargoType: cargoType,
                              cargoDescription: cargoDescription,
                              weightKg: weightKg,
                              volumeM3: volumeM3,
                              fragile: fragile,
                              requiresLiftgate: requiresLiftgate,
                              deliveryUrgency: deliveryUrgency,
                              pickupSchedule: pickupSchedule,
                              pickupScheduleIso: pickupScheduleIso,
                              requestData: requestData,
                            ),
                      icon: const Icon(Icons.send_rounded, color: Colors.white),
                      label: _isSubmitting
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                valueColor: AlwaysStoppedAnimation<Color>(
                                  Colors.white,
                                ),
                              ),
                            )
                          : Text(
                              context.tr('price.estimate.submitRequest'),
                              style: const TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: appColors.primaryAction,
                        padding: const EdgeInsets.symmetric(vertical: 16),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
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

  Widget _buildSummaryCard({
    required String pickupLabel,
    required String pickupAddress,
    required String destinationLabel,
    required String destinationAddress,
    required String distanceDisplay,
    required String cargoType,
    required String cargoDescription,
    required String weightKg,
    required String volumeM3,
    required bool fragile,
    required bool requiresLiftgate,
    required String deliveryUrgency,
    required String pickupSchedule,
  }) {
    final itemsCard = _buildItemsBreakdownCard();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _buildRouteCard(
          pickupLabel: pickupLabel,
          pickupAddress: pickupAddress,
          destinationLabel: destinationLabel,
          destinationAddress: destinationAddress,
          distanceDisplay: distanceDisplay,
        ),
        const SizedBox(height: 16),
        _buildCargoDetailsCard(
          cargoType: cargoType,
          cargoDescription: cargoDescription,
          weightKg: weightKg,
          volumeM3: volumeM3,
          fragile: fragile,
          requiresLiftgate: requiresLiftgate,
          deliveryUrgency: deliveryUrgency,
          pickupSchedule: pickupSchedule,
        ),
        if (itemsCard != null) ...[const SizedBox(height: 16), itemsCard],
        const SizedBox(height: 16),
        _buildPricingCard(),
      ],
    );
  }

  Widget _buildRouteCard({
    required String pickupLabel,
    required String pickupAddress,
    required String destinationLabel,
    required String destinationAddress,
    required String distanceDisplay,
  }) {
    final appColors = context.appColors;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: appColors.outline.withValues(alpha: 0.15)),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.03),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                margin: const EdgeInsets.only(top: 2),
                width: 26,
                height: 26,
                decoration: BoxDecoration(
                  color: appColors.accent.withValues(alpha: 0.14),
                  shape: BoxShape.circle,
                ),
                child: Center(
                  child: Container(
                    width: 10,
                    height: 10,
                    decoration: BoxDecoration(
                      color: appColors.accent,
                      shape: BoxShape.circle,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.tr('price.estimate.pickup').toUpperCase(),
                      style: TextStyle(
                        color: appColors.accent,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.1,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      pickupLabel,
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (pickupAddress.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        pickupAddress,
                        style: TextStyle(
                          color: appColors.secondaryText,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.only(left: 12, top: 4, bottom: 4),
            child: Row(
              children: [
                Container(
                  width: 2,
                  height: 32,
                  color: appColors.outline.withValues(alpha: 0.35),
                ),
                const SizedBox(width: 16),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: appColors.surfaceVariant,
                    borderRadius: BorderRadius.circular(12),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.alt_route_rounded,
                        size: 14,
                        color: appColors.accent,
                      ),
                      const SizedBox(width: 6),
                      Text(
                        distanceDisplay,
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
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                margin: const EdgeInsets.only(top: 2),
                width: 26,
                height: 26,
                decoration: BoxDecoration(
                  color: appColors.danger.withValues(alpha: 0.12),
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.location_on,
                  size: 16,
                  color: appColors.danger,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.tr('price.estimate.dropoff').toUpperCase(),
                      style: TextStyle(
                        color: appColors.danger,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.1,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      destinationLabel,
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (destinationAddress.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        destinationAddress,
                        style: TextStyle(
                          color: appColors.secondaryText,
                          fontSize: 12,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildCargoDetailsCard({
    required String cargoType,
    required String cargoDescription,
    required String weightKg,
    required String volumeM3,
    required bool fragile,
    required bool requiresLiftgate,
    required String deliveryUrgency,
    required String pickupSchedule,
  }) {
    final appColors = context.appColors;
    final isUrgent = deliveryUrgency.toLowerCase() == 'urgent';

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: appColors.outline.withValues(alpha: 0.15)),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.03),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                Icons.inventory_2_outlined,
                size: 20,
                color: appColors.primaryAction,
              ),
              const SizedBox(width: 8),
              Text(
                'Cargo & Shipment Details',
                style: TextStyle(
                  color: appColors.primaryText,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          _buildDetailRow(
            icon: Icons.category_outlined,
            label: context.tr('price.estimate.cargoType'),
            value: cargoType,
          ),
          const SizedBox(height: 10),
          _buildDetailRow(
            icon: Icons.scale_outlined,
            label: context.tr('price.estimate.weight'),
            value: '$weightKg kg',
          ),
          const SizedBox(height: 10),
          _buildDetailRow(
            icon: Icons.view_in_ar_outlined,
            label: context.tr('price.estimate.volume'),
            value: '$volumeM3 m³',
          ),
          const SizedBox(height: 10),
          _buildDetailRow(
            icon: Icons.speed_outlined,
            label: context.tr('price.estimate.urgency'),
            customValue: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
              decoration: BoxDecoration(
                color: isUrgent
                    ? appColors.danger.withValues(alpha: 0.1)
                    : appColors.accent.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                deliveryUrgency.toUpperCase(),
                style: TextStyle(
                  color: isUrgent ? appColors.danger : appColors.accent,
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
          if (pickupSchedule.isNotEmpty && pickupSchedule != '-') ...[
            const SizedBox(height: 10),
            _buildDetailRow(
              icon: Icons.event_outlined,
              label: context.tr('price.estimate.pickupSchedule'),
              value: pickupSchedule,
            ),
          ],
          if (fragile || requiresLiftgate) ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (fragile)
                  _buildBadgePill(
                    icon: Icons.shield_outlined,
                    label: 'Fragile Handling',
                    color: Colors.amber.shade800,
                    bgColor: Colors.amber.withValues(alpha: 0.12),
                  ),
                if (requiresLiftgate)
                  _buildBadgePill(
                    icon: Icons.elevator_outlined,
                    label: 'Liftgate Required',
                    color: appColors.accent,
                    bgColor: appColors.accent.withValues(alpha: 0.12),
                  ),
              ],
            ),
          ],
          if (cargoDescription.isNotEmpty &&
              cargoDescription != cargoType &&
              cargoDescription != 'Standard cargo shipment') ...[
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: appColors.surfaceVariant.withValues(alpha: 0.5),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.notes_rounded,
                    size: 16,
                    color: appColors.secondaryText,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      cargoDescription,
                      style: TextStyle(
                        color: appColors.secondaryText,
                        fontSize: 13,
                        fontStyle: FontStyle.italic,
                      ),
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

  Widget? _buildItemsBreakdownCard() {
    final appColors = context.appColors;
    final itemsList = _estimate?['breakdown']?['items'] as List<dynamic>?;
    final currency = _estimate?['currency']?.toString() ?? 'ETB';

    if (itemsList == null || itemsList.isEmpty) return null;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: appColors.outline.withValues(alpha: 0.15)),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.03),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                Icons.format_list_bulleted_rounded,
                size: 20,
                color: appColors.primaryAction,
              ),
              const SizedBox(width: 8),
              Text(
                context.tr('price.estimate.itemsTotal'),
                style: TextStyle(
                  color: appColors.primaryText,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          ...itemsList.map((item) {
            final mName =
                item['materialName'] ?? item['materialCode'] ?? 'Item';
            final qty = item['quantity'];
            final sym = item['unitSymbol'] ?? item['unitCode'] ?? '';
            final total = item['lineTotal'];
            final rate = item['appliedRate'];

            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              decoration: BoxDecoration(
                color: appColors.surfaceVariant.withValues(alpha: 0.4),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          '$mName',
                          style: TextStyle(
                            color: appColors.primaryText,
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          rate != null
                              ? '$qty $sym • ${_formatPrice(rate, currency)} / $sym'
                              : '$qty $sym',
                          style: TextStyle(
                            color: appColors.secondaryText,
                            fontSize: 12,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    _formatPrice(total, currency),
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
            );
          }),
        ],
      ),
    );
  }

  Widget _buildPricingCard() {
    final appColors = context.appColors;

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: appColors.outline.withValues(alpha: 0.15)),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.03),
            blurRadius: 16,
            offset: Offset(0, 6),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(
                Icons.receipt_long_outlined,
                size: 20,
                color: appColors.primaryAction,
              ),
              const SizedBox(width: 8),
              Text(
                'Fare Breakdown',
                style: TextStyle(
                  color: appColors.primaryText,
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          const SizedBox(height: 18),
          ..._buildEstimateSection(context),
        ],
      ),
    );
  }

  Widget _buildDetailRow({
    required IconData icon,
    required String label,
    String? value,
    Widget? customValue,
  }) {
    final appColors = context.appColors;
    return Row(
      children: [
        Icon(icon, size: 16, color: appColors.secondaryText),
        const SizedBox(width: 8),
        Text(
          label,
          style: TextStyle(color: appColors.secondaryText, fontSize: 13),
        ),
        const Spacer(),
        if (customValue != null)
          customValue
        else if (value != null)
          Text(
            value,
            style: TextStyle(
              color: appColors.primaryText,
              fontSize: 13,
              fontWeight: FontWeight.w600,
            ),
          ),
      ],
    );
  }

  Widget _buildBadgePill({
    required IconData icon,
    required String label,
    required Color color,
    required Color bgColor,
  }) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 14, color: color),
          const SizedBox(width: 5),
          Text(
            label,
            style: TextStyle(
              color: color,
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _buildEstimateSection(BuildContext context) {
    final appColors = context.appColors;
    if (_isLoadingEstimate) {
      return [
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 28),
          child: Column(
            children: [
              CircularProgressIndicator(color: appColors.primaryAction),
              const SizedBox(height: 14),
              Text(
                'Calculating live freight quote...',
                style: TextStyle(color: appColors.secondaryText, fontSize: 13),
              ),
            ],
          ),
        ),
      ];
    }
    if (_estimateError != null) {
      return [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: appColors.danger.withValues(alpha: 0.08),
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: appColors.danger.withValues(alpha: 0.3)),
          ),
          child: Column(
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(
                    Icons.warning_amber_rounded,
                    color: appColors.danger,
                    size: 22,
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      _estimateError!,
                      style: TextStyle(
                        color: appColors.danger,
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: _fetchEstimate,
                  icon: const Icon(Icons.refresh, size: 18),
                  label: Text(context.tr('general.retry')),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: appColors.danger,
                    side: BorderSide(
                      color: appColors.danger.withValues(alpha: 0.5),
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ];
    }
    final currency = _estimate?['currency']?.toString() ?? 'ETB';
    final minimumVolume = (_estimate?['capacity']?['minimumVolumeM3'] as num?)
        ?.toDouble();

    return [
      if (_isBelowMinimum) ...[
        Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 16),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: Colors.red.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: Colors.red.withValues(alpha: 0.4)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(
                Icons.warning_amber_rounded,
                color: Colors.red,
                size: 24,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.tr('price.estimate.belowMinimum'),
                      style: const TextStyle(
                        color: Colors.red,
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      context
                          .tr('price.estimate.belowMinimumDesc')
                          .replaceAll(
                            '{volume}',
                            minimumVolume == null
                                ? ''
                                : minimumVolume.toStringAsFixed(
                                    minimumVolume % 1 == 0 ? 0 : 2,
                                  ),
                          ),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 12,
                      ),
                    ),
                    if (_estimate?['capacity']?['reasons'] is List) ...[
                      const SizedBox(height: 6),
                      ...(_estimate!['capacity']['reasons'] as List).map(
                        (r) => Text(
                          '• $r',
                          style: const TextStyle(
                            color: Colors.red,
                            fontSize: 11,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
      if (_isCapacityExceeded) ...[
        Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 16),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: Colors.red.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: Colors.red.withValues(alpha: 0.4)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(
                Icons.warning_amber_rounded,
                color: Colors.red,
                size: 24,
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.tr('price.estimate.capacityExceeded'),
                      style: const TextStyle(
                        color: Colors.red,
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      context.tr('price.estimate.capacityExceededDesc'),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 12,
                      ),
                    ),
                    if (_estimate?['capacity']?['reasons'] is List) ...[
                      const SizedBox(height: 6),
                      ...(_estimate!['capacity']['reasons'] as List).map(
                        (r) => Text(
                          '• $r',
                          style: const TextStyle(
                            color: Colors.red,
                            fontSize: 11,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
      if (_isManualReview) ...[
        Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 16),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: Colors.amber.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(14),
            border: Border.all(color: Colors.amber.withValues(alpha: 0.4)),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Icon(Icons.info_outline, color: Colors.amber, size: 24),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      context.tr('price.estimate.provisionalEstimate'),
                      style: const TextStyle(
                        color: Colors.amber,
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      context.tr('price.estimate.provisionalEstimateDesc'),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 12,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
      if (_estimate?['range'] is Map) ...[
        Builder(
          builder: (context) {
            final range = _estimate!['range'] as Map;
            final low = (range['low'] as num?)?.toStringAsFixed(0) ?? '--';
            final high = (range['high'] as num?)?.toStringAsFixed(0) ?? '--';
            final count = (range['sampleSize'] as num?)?.toInt() ?? 0;
            return Container(
              width: double.infinity,
              margin: const EdgeInsets.only(bottom: 16),
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: appColors.accent.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(
                  color: appColors.accent.withValues(alpha: 0.35),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context
                        .tr('price.estimate.range')
                        .replaceAll('{low}', low)
                        .replaceAll('{high}', high),
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: appColors.primaryText,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    context
                        .tr('price.estimate.rangeSample')
                        .replaceAll('{count}', '$count'),
                    style: TextStyle(
                      fontSize: 11,
                      color: appColors.secondaryText,
                    ),
                  ),
                ],
              ),
            );
          },
        ),
      ],
      _buildPriceRow(
        context.tr('price.estimate.baseFreightPrice'),
        _formatPrice(_estimate?['baseFreight'], currency),
      ),
      if (_estimate?['distance'] != null) ...[
        const SizedBox(height: 12),
        _buildPriceRow(
          context.tr('price.estimate.distance'),
          _formatPrice(_estimate?['distance'], currency),
        ),
      ],
      if (_estimate?['itemsTotal'] != null &&
          (_estimate?['itemsTotal'] as num?) != 0) ...[
        const SizedBox(height: 12),
        _buildPriceRow(
          context.tr('price.estimate.itemsTotal'),
          _formatPrice(_estimate?['itemsTotal'], currency),
        ),
      ],
      if (_estimate?['services'] != null &&
          (_estimate?['services'] as num?) != 0) ...[
        const SizedBox(height: 12),
        _buildPriceRow(
          'Services',
          _formatPrice(_estimate?['services'], currency),
        ),
      ],
      if (_estimate?['adjustments'] != null &&
          (_estimate?['adjustments'] as num?) != 0) ...[
        const SizedBox(height: 12),
        _buildPriceRow(
          context.tr('price.estimate.adjustments'),
          _formatPrice(_estimate?['adjustments'], currency),
        ),
      ],
      if (_estimate?['seasonal'] != null &&
          (_estimate?['seasonal'] as num?) != 0) ...[
        const SizedBox(height: 12),
        _buildPriceRow(
          context.tr('price.estimate.seasonal'),
          _formatPrice(_estimate?['seasonal'], currency),
        ),
      ],
      if (_estimate?['discounts'] != null &&
          (_estimate?['discounts'] as num?) != 0) ...[
        const SizedBox(height: 12),
        _buildPriceRow(
          context.tr('price.estimate.discounts'),
          '- ${_formatPrice(_estimate?['discounts'], currency)}',
        ),
      ],
      if (_estimate?['subtotal'] != null) ...[
        const SizedBox(height: 14),
        Divider(color: appColors.outline.withValues(alpha: 0.4), thickness: 1),
        const SizedBox(height: 10),
        _buildPriceRow(
          context.tr('price.estimate.subtotal'),
          _formatPrice(_estimate?['subtotal'], currency),
        ),
      ],
      const SizedBox(height: 12),
      _buildPriceRow(
        context.tr('price.estimate.taxesSurcharges'),
        _formatPrice(_estimate?['taxesSurcharges'], currency),
      ),
      const SizedBox(height: 12),
      _buildPriceRow(
        context.tr('price.estimate.serviceFee'),
        _formatPrice(_estimate?['serviceFee'], currency),
      ),
      if (_estimate?['minimumApplied'] == true) ...[
        const SizedBox(height: 10),
        Row(
          children: [
            Icon(Icons.info_outline, size: 14, color: appColors.secondaryText),
            const SizedBox(width: 6),
            Expanded(
              child: Text(
                context.tr('price.estimate.minimumFareNote'),
                style: TextStyle(
                  color: appColors.secondaryText,
                  fontSize: 11,
                  fontStyle: FontStyle.italic,
                ),
              ),
            ),
          ],
        ),
      ],
      const SizedBox(height: 20),
      Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
        decoration: BoxDecoration(
          color: appColors.primaryAction.withValues(alpha: 0.08),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: appColors.primaryAction.withValues(alpha: 0.2),
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('price.estimate.totalEstimated'),
                  style: TextStyle(
                    color: appColors.primaryAction,
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  'Includes all fees & taxes',
                  style: TextStyle(
                    color: appColors.secondaryText,
                    fontSize: 11,
                  ),
                ),
              ],
            ),
            Text(
              _formatPrice(_estimate?['total'], currency),
              style: TextStyle(
                color: appColors.primaryAction,
                fontSize: 22,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ),
      ),
    ];
  }

  Widget _buildPriceRow(String title, String amount) {
    final appColors = context.appColors;

    return PriceRow(colors: appColors, label: title, amount: amount);
  }

  Booking _buildBooking({
    required String pickupLabel,
    required String pickupAddress,
    required String destinationLabel,
    required String destinationAddress,
    required String cargoType,
    required String cargoDescription,
    required String weightKg,
    required String distanceDisplay,
  }) {
    final pickupValue = pickupLabel.isNotEmpty
        ? pickupLabel
        : 'Pickup Location';
    final dropoffValue = destinationLabel.isNotEmpty
        ? destinationLabel
        : 'Destination Location';
    final pickupSummary = pickupAddress.isNotEmpty
        ? '$pickupValue • $pickupAddress'
        : pickupValue;
    final dropoffSummary = destinationAddress.isNotEmpty
        ? '$dropoffValue • $destinationAddress'
        : dropoffValue;

    final total = (_estimate?['total'] as num?)?.toDouble() ?? 0;
    final currency = _estimate?['currency']?.toString() ?? 'ETB';
    final shipType = widget.requestData?['scheduleType']?.toString() ?? 'asap';
    return Booking(
      id: 'BK-1024',
      pickup: pickupSummary,
      dropoff: dropoffSummary,
      distance: distanceDisplay,
      estimatedTime: '3h 20m',
      cargoType: cargoType,
      weight: '$weightKg kg',
      loadDescription: cargoDescription,
      subtotal: _formatPrice(_estimate?['baseFreight'], currency),
      serviceFee: _formatPrice(_estimate?['serviceFee'], currency),
      taxes: _formatPrice(_estimate?['taxesSurcharges'], currency),
      total: _formatPrice(total, currency),
      scheduleType: shipType,
    );
  }

  Future<void> _submitShipmentRequest({
    required Booking baseBooking,
    required Map<String, dynamic>? pickup,
    required Map<String, dynamic>? destination,
    required String cargoType,
    required String cargoDescription,
    required String weightKg,
    required String volumeM3,
    required bool fragile,
    required bool requiresLiftgate,
    required String deliveryUrgency,
    required String pickupSchedule,
    String? pickupScheduleIso,
    required Map<String, dynamic>? requestData,
  }) async {
    final authNotifier = ref.read(authProvider.notifier);
    final accessToken = await authNotifier.getValidAccessToken();

    if (accessToken == null || accessToken.isEmpty) {
      if (!mounted) return;
      // Push login — preserves all form state below
      await Navigator.pushNamed(context, '/login');
      if (!mounted) return;
      // Re-check after auth flow
      final state = ref.read(authProvider);
      if (!state.isAuthenticated) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(context.tr('price.estimate.notAuthenticated')),
          ),
        );
        return;
      }
      // Now authenticated — proceed with real token
      final freshToken = state.accessToken;
      if (freshToken == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(context.tr('price.estimate.notAuthenticated')),
          ),
        );
        return;
      }
      await _createShipment(
        accessToken: freshToken,
        baseBooking: baseBooking,
        pickup: pickup,
        destination: destination,
        cargoType: cargoType,
        cargoDescription: cargoDescription,
        weightKg: weightKg,
        volumeM3: volumeM3,
        fragile: fragile,
        requiresLiftgate: requiresLiftgate,
        deliveryUrgency: deliveryUrgency,
        pickupSchedule: pickupSchedule,
        pickupScheduleIso: pickupScheduleIso,
        requestData: requestData,
      );
      return;
    }

    await _createShipment(
      accessToken: accessToken,
      baseBooking: baseBooking,
      pickup: pickup,
      destination: destination,
      cargoType: cargoType,
      cargoDescription: cargoDescription,
      weightKg: weightKg,
      volumeM3: volumeM3,
      fragile: fragile,
      requiresLiftgate: requiresLiftgate,
      deliveryUrgency: deliveryUrgency,
      pickupSchedule: pickupSchedule,
      pickupScheduleIso: pickupScheduleIso,
      requestData: requestData,
    );
  }

  Future<void> _createShipment({
    required String accessToken,
    required Booking baseBooking,
    required Map<String, dynamic>? pickup,
    required Map<String, dynamic>? destination,
    required String cargoType,
    required String cargoDescription,
    required String weightKg,
    required String volumeM3,
    required bool fragile,
    required bool requiresLiftgate,
    required String deliveryUrgency,
    required String pickupSchedule,
    String? pickupScheduleIso,
    required Map<String, dynamic>? requestData,
  }) async {
    final cargoPhotos =
        (requestData?['cargoPhotos'] as List<dynamic>?)
            ?.map((item) => item.toString())
            .where((item) => item.trim().isNotEmpty)
            .toList() ??
        const <String>[];

    if (pickup == null || destination == null) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('price.estimate.locationRequired'))),
      );
      return;
    }

    final payload = <String, dynamic>{
      ...requestData ?? {},
      'cargoType': cargoType,
      'cargoDescription': cargoDescription,
      'weightKg': double.tryParse(weightKg.replaceAll(',', '')) ?? 0,
      'volumeM3': double.tryParse(volumeM3) ?? 0,
      'fragile': fragile,
      'requiresLiftgate': requiresLiftgate,
      'cargoPhotos': cargoPhotos,
      'pickup': pickup,
      'destination': destination,
      'distanceKm': (requestData?['distanceKm'] is num)
          ? (requestData!['distanceKm'] as num).toDouble()
          : 0.0,
    };

    if (deliveryUrgency.isNotEmpty) {
      payload['deliveryUrgency'] = deliveryUrgency;
    }
    if (pickupSchedule.isNotEmpty) {
      payload['pickupSchedule'] = pickupSchedule;
    }

    payload.removeWhere((key, value) => value == null);

    setState(() => _isSubmitting = true);
    try {
      final repository = ref.read(shipmentRepositoryProvider);
      final result = await repository.createShipment(
        accessToken: accessToken,
        payload: payload,
      );

      if (!mounted) return;
      if (!result.success) {
        final rawMsg = result.message ?? 'error.generic';
        final friendlyMsg = rawMsg.contains('Invalid input')
            ? context.tr('price.estimate.validationError')
            : safeTr(context, rawMsg);

        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(friendlyMsg)));
        return;
      }

      final createdBooking = baseBooking.copyWith(
        driverName: null,
        driverType: null,
      );

      final backendScheduleType = result.data?['scheduleType']?.toString();

      final bookingForNextStep = Booking(
        id: result.requestNo ?? createdBooking.id,
        shipmentId: result.shipmentId ?? '',
        pickup: createdBooking.pickup,
        dropoff: createdBooking.dropoff,
        distance: createdBooking.distance,
        estimatedTime: createdBooking.estimatedTime,
        cargoType: createdBooking.cargoType,
        weight: createdBooking.weight,
        loadDescription: createdBooking.loadDescription,
        subtotal: createdBooking.subtotal,
        serviceFee: createdBooking.serviceFee,
        taxes: createdBooking.taxes,
        total: createdBooking.total,
        pickupSchedule: pickupSchedule.isNotEmpty ? pickupSchedule : null,
        pickupScheduleIso:
            (pickupScheduleIso != null && pickupScheduleIso.isNotEmpty)
            ? pickupScheduleIso
            : null,
        scheduleType: backendScheduleType ?? createdBooking.scheduleType,
      );

      Navigator.pushNamed(context, '/payment', arguments: bookingForNextStep);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            NetworkErrorMapper.localize(
              e,
              tr: context.tr,
              fallbackKey: 'error.generic',
            ),
          ),
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _isSubmitting = false);
      }
    }
  }

  String _formatPrice(dynamic amount, String? currency) {
    final value = (amount is num) ? amount.toDouble() : 0.0;
    return _formatCurrency(value, currency);
  }

  String _formatCurrency(double amount, String? currency) {
    final currencyCode = (currency == null || currency.isEmpty)
        ? 'ETB'
        : currency;
    final formatted = _formatNumber(amount);
    return '$formatted $currencyCode';
  }

  String _formatNumber(double value) {
    final parts = value.toStringAsFixed(2).split('.');
    final intPart = parts[0];
    final decPart = parts[1];
    final buffer = StringBuffer();
    for (var i = 0; i < intPart.length; i++) {
      final remaining = intPart.length - i;
      buffer.write(intPart[i]);
      if (remaining > 1 && remaining % 3 == 1) {
        buffer.write(',');
      }
    }
    buffer.write('.');
    buffer.write(decPart);
    return buffer.toString();
  }
}
