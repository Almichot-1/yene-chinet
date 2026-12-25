import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../../../core/app_routes.dart';
import '../../../../core/connectivity/connectivity_utils.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/widgets/retry_snackbar.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../data/driver_repository.dart';
import '../../models/trip.dart';
import '../../providers/trip_provider.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/utils/image_compressor.dart';

class PickupConfirmationScreen extends ConsumerStatefulWidget {
  final String? tripId;

  const PickupConfirmationScreen({super.key, this.tripId});

  @override
  ConsumerState<PickupConfirmationScreen> createState() =>
      _PickupConfirmationScreenState();
}

class _PickupConfirmationScreenState
    extends ConsumerState<PickupConfirmationScreen> {
  List<Uint8List> _pickedImages = [];

  final List<String> _confirmedImageUrls = [];
  final ImagePicker _imagePicker = ImagePicker();
  bool _isUploading = false;

  /// Single source of truth for whether a photo has been taken.
  bool get _hasPhoto => _pickedImages.isNotEmpty;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _resolveTripId();
    });
  }

  void _resolveTripId() {
    final tripId = widget.tripId ?? _tripIdFromArgs();
    if (tripId == null) return;

    final current = ref.read(activeTripProvider).asData?.value;
    if (current == null || current.id != tripId) {
      ref.read(activeTripProvider.notifier).loadTrip(tripId);
    }
  }

  String? _tripIdFromArgs() {
    final args = ModalRoute.of(context)?.settings.arguments
        as Map<String, dynamic>?;
    return args?['tripId'] as String?;
  }

  Future<void> _pickFile() async {
    if (_pickedImages.length >= 5) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('pickup_upload_limit_error'))),
      );
      return;
    }
    try {
      final result = await _imagePicker.pickImage(source: ImageSource.camera);
      if (!mounted) return;
      if (result != null) {
        // Read bytes for cross-platform display (works on mobile and web)
        final bytes = await result.readAsBytes();
        if (!mounted) return;
        setState(() => _isUploading = true);
        final processedBytes = await ImageCompressor.compressAndWatermark(bytes);
        if (!mounted) return;
        setState(() {
          _pickedImages.add(processedBytes);
          _confirmedImageUrls.clear();
          _isUploading = false;
        });
      }
    } catch (e) {
      if (!mounted) return;
      final message = NetworkErrorMapper.isNetworkFailure(e)
          ? context.tr(NetworkErrorMapper.keyFor(e))
          : context.tr('pickup_camera_error');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message)),
      );
    }
  }

  Future<void> _confirmPickup() async {
    if (!_hasPhoto) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('pickup_take_photo_first'))),
      );
      return;
    }

    if (!await isOnlineNow(ref)) {
      if (!mounted) return;
      showRetrySnackBar(
        context,
        message: context.tr('common_offline'),
        onRetry: _confirmPickup,
      );
      return;
    }

    setState(() => _isUploading = true);

    try {
      final driverRepo = ref.read(driverRepositoryProvider);
      // Proof photos are uploaded through Trip's pre-signed URL endpoint
      // (bucket yc-proofs); the trip stores the returned keys (photoIds).
      final proofTripId = widget.tripId ??
          _tripIdFromArgs() ??
          ref.read(activeTripProvider).asData?.value?.id;
      if (proofTripId == null) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('pickup_trip_data_error'))),
        );
        return;
      }
      final imageUrls = List<String>.of(_confirmedImageUrls);
      for (var i = imageUrls.length; i < _pickedImages.length; i++) {
        final url = await driverRepo.uploadToImgBBFromBytes(
          fileName: 'pickup_${DateTime.now().millisecondsSinceEpoch}.jpg',
          bytes: _pickedImages[i],
          presignPath: '/trips/$proofTripId/uploads',
          extra: const {'purpose': 'PICKUP'},
        );
        imageUrls.add(url);
        _confirmedImageUrls.add(url);
      }

      final activeTrip = ref.read(activeTripProvider.notifier);
      final trip = ref.read(activeTripProvider).asData?.value;
      if (trip == null) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('pickup_trip_data_error'))),
        );
        return;
      }

      final result = await activeTrip.confirmPickup(trip.id, imageUrls);
      if (result == null) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('pickup_failed_confirm'))),
        );
        return;
      }

      if (!mounted) return;
      Navigator.pushReplacementNamed(
        context,
        AppRoutes.tracking,
        arguments: {'tripId': trip.id},
      );
    } catch (e) {
      if (!mounted) return;
      final messageText = NetworkErrorMapper.displayMessage(
        e,
        translate: (key) => context.tr(key),
      );
      if (NetworkErrorMapper.isNetworkFailure(e)) {
        showRetrySnackBar(
          context,
          message: messageText,
          onRetry: _confirmPickup,
          backgroundColor: Theme.of(context).colorScheme.error,
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(messageText),
            backgroundColor: Theme.of(context).colorScheme.error,
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _isUploading = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final trip = ref.watch(activeTripProvider).asData?.value;
    final hasError = ref.watch(activeTripProvider) is AsyncError;
    final isLoading = ref.watch(activeTripProvider) is AsyncLoading;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(child: PageHeader(titleKey: 'pickup_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: isLoading
                  ? const Center(child: CircularProgressIndicator())
                  : hasError
                      ? Center(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(context.tr('pickup_failed_load')),
                              const SizedBox(height: 16),
                              ElevatedButton(
                                onPressed: _resolveTripId,
                                child: Text(context.tr('common_retry')),
                              ),
                            ],
                          ),
                        )
                      : trip == null
                          ? Center(child: Text(context.tr('pickup_trip_not_found')))
                          : SingleChildScrollView(
                              padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const SizedBox(height: 8),
                          Text(
                            context.tr('pickup_arrived_question'),
                            style: TextStyle(
                              fontSize: 24,
                              fontWeight: FontWeight.w800,
                              color: colors.primaryText,
                            ),
                          ),
            const SizedBox(height: 8),
            Text(
              context.tr('pickup_review_details_desc'),
              style: TextStyle(
                fontSize: 14,
                color: colors.secondaryText,
                fontWeight: FontWeight.w500,
                height: 1.5,
              ),
            ),
            const SizedBox(height: 32),
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: colors.surface,
                borderRadius: BorderRadius.circular(20),
                boxShadow: AppShadows.medium,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            context.tr('pickup_request_no'),
                            style: TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: colors.secondaryText,
                            ),
                          ),
                          Text(
                            (trip.shipmentId.isNotEmpty ? trip.shipmentId.substring(0, trip.shipmentId.length.clamp(0, 8)).toUpperCase() : null) ?? '--',
                            style: TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w900,
                              color: colors.primaryText,
                            ),
                          ),
                        ],
                      ),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        decoration: BoxDecoration(
                          color: colors.selectedSurface,
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              Icons.history_rounded,
                              size: 14,
                              color: colors.accent,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              context.tr('pickup_pending'),
                              style: TextStyle(
                                color: colors.accent,
                                fontWeight: FontWeight.w800,
                                fontSize: 10,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    child: Divider(color: colors.outline),
                  ),
                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: colors.surfaceVariant,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Column(
                      children: [
                        _buildDetailRow(
                          icon: Icons.inventory_2_outlined,
                          label: context.tr('pickup_cargo_type'),
                          value: (trip.cargoType ?? trip.cargoDescription) ?? '--',
                        ),
                        const SizedBox(height: 12),
                        _buildDetailRow(
                          icon: Icons.monitor_weight_outlined,
                          label: context.tr('pickup_weight'),
                          value: trip.weightKg?.toStringAsFixed(1) ?? '--',
                        ),
                        const SizedBox(height: 12),
                        _buildDetailRow(
                          icon: Icons.route_outlined,
                          label: context.tr('pickup_distance'),
                          value: trip.distanceKm != null
                              ? '${trip.distanceKm!.toStringAsFixed(1)} ${context.tr('common_km')}'
                              : '--',
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 16),
                  _buildPickupAddressCard(context, colors, trip),
                  const SizedBox(height: 12),
                  _buildDropoffReference(context, colors, trip),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 16),
                    child: Divider(color: colors.outline),
                  ),
                  _buildEstimatedPriceRow(context, colors, trip),
                ],
              ),
            ),
            const SizedBox(height: 32),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  context.tr('pickup_upload_photo'),
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: colors.primaryText,
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: colors.danger.withAlpha(13),
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(
                    context.tr('common_required'),
                    style: TextStyle(
                      color: colors.danger,
                      fontWeight: FontWeight.w800,
                      fontSize: 10,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            GestureDetector(
              onTap: (_isUploading || _pickedImages.length >= 5)
                  ? null
                  : _pickFile,
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: colors.surface,
                  borderRadius: BorderRadius.circular(20),
                ),
                child: Column(
                  children: [
                    if (_pickedImages.isEmpty)
                      CustomPaint(
                        size: const Size(double.infinity, 120),
                        painter: DashedBorderPainter(color: colors.outline),
                        child: Center(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: colors.selectedSurface,
                                  shape: BoxShape.circle,
                                ),
                                child: Icon(
                                  Icons.add_a_photo_rounded,
                                  color: colors.accent,
                                  size: 30,
                                ),
                              ),
                              const SizedBox(height: 12),
                              Text(
                                context.tr('pickup_take_photos_hint'),
                                style: TextStyle(
                                  color: colors.primaryAction,
                                  fontWeight: FontWeight.w800,
                                  fontSize: 16,
                                ),
                                textAlign: TextAlign.center,
                              ),
                              const SizedBox(height: 4),
                              Text(
                                context.tr('pickup_tap_camera'),
                                style: TextStyle(
                                  color: colors.secondaryText,
                                  fontSize: 12,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ],
                          ),
                        ),
                      )
                    else
                      Wrap(
                        spacing: 12,
                        runSpacing: 12,
                        children: [
                          ..._pickedImages.asMap().entries.map((entry) {
                            final index = entry.key;
                            final bytes = entry.value;
                            return Stack(
                              children: [
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(16),
                                  child: Image.memory(
                                    bytes,
                                    width: 100,
                                    height: 100,
                                    fit: BoxFit.cover,
                                  ),
                                ),
                                Positioned(
                                  top: 4,
                                  right: 4,
                                  child: GestureDetector(
                                    onTap: _isUploading
                                        ? null
                                        : () {
                                            setState(() {
                                              _pickedImages.removeAt(index);
                                              _confirmedImageUrls.clear();
                                            });
                                          },
                                    child: Container(
                                      padding: const EdgeInsets.all(4),
                                      decoration: const BoxDecoration(
                                        color: Colors.black54,
                                        shape: BoxShape.circle,
                                      ),
                                      child: const Icon(
                                        Icons.close,
                                        color: Colors.white,
                                        size: 16,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            );
                          }),
                          if (_pickedImages.length < 5)
                            GestureDetector(
                              onTap: _pickFile,
                              child: Container(
                                width: 100,
                                height: 100,
                                decoration: BoxDecoration(
                                  color: colors.selectedSurface,
                                  borderRadius: BorderRadius.circular(16),
                                  border: Border.all(color: colors.outline),
                                ),
                                child: Icon(
                                  Icons.add_a_photo_rounded,
                                  color: colors.accent,
                                  size: 32,
                                ),
                              ),
                            ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 40),
            ElevatedButton.icon(
              onPressed: _isUploading ? null : _confirmPickup,
              icon: _isUploading
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                      ),
                    )
                  : const Icon(Icons.check_circle_outline_rounded, size: 20),
              label: Text(
                _isUploading ? context.tr('pickup_confirming') : context.tr('pickup_confirm'),
                style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
              ),
              style: ElevatedButton.styleFrom(
                backgroundColor: colors.primaryAction,
                foregroundColor: Colors.white,
                minimumSize: const Size(double.infinity, 56),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                ),
                elevation: 4,
                shadowColor: colors.primaryAction.withAlpha(77),
              ),
            ),
          ],
        ),
      ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildDetailRow({
    required IconData icon,
    required String label,
    required String value,
  }) {
    final colors = context.appColors;
    return Row(
      children: [
        Icon(icon, size: 16, color: colors.accent),
        const SizedBox(width: 10),
        Text(
          label,
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w600,
            color: colors.secondaryText,
          ),
        ),
        const Spacer(),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w800,
              color: colors.primaryText,
            ),
            overflow: TextOverflow.ellipsis,
            maxLines: 2,
          ),
        ),
      ],
    );
  }

  /// Rich multi-line pickup address card using structured fields,
  /// falling back to the flat [Trip.pickupAddress] when unavailable.
  Widget _buildPickupAddressCard(
    BuildContext context,
    AppSemanticColors colors,
    Trip trip,
  ) {
    final pickupLines = <String>[];
    if (trip.pickupLabel != null) pickupLines.add(trip.pickupLabel!);
    if (trip.pickupAddressLine1 != null) pickupLines.add(trip.pickupAddressLine1!);
    if (trip.pickupAddressLine2 != null) pickupLines.add(trip.pickupAddressLine2!);
    final cityRegion = [
      trip.pickupCity,
      trip.pickupRegion,
    ].where((x) => x != null && x.isNotEmpty).join(', ');
    if (cityRegion.isNotEmpty) pickupLines.add(cityRegion);
    // Fallback if no structured fields were populated
    if (pickupLines.isEmpty) pickupLines.add(trip.pickupAddress);

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surfaceVariant,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(Icons.location_on_rounded, color: colors.accent, size: 20),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('pickup_location'),
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: colors.secondaryText,
                  ),
                ),
                const SizedBox(height: 4),
                for (final line in pickupLines)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Text(
                      line,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                        color: colors.primaryText,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Compact dropoff reference showing label and city/region only.
  Widget _buildDropoffReference(
    BuildContext context,
    AppSemanticColors colors,
    Trip trip,
  ) {
    final parts = <String>[];
    if (trip.dropoffLabel != null && trip.dropoffLabel!.isNotEmpty) {
      parts.add(trip.dropoffLabel!);
    }
    final cityRegion = [
      trip.dropoffCity,
      trip.dropoffRegion,
    ].where((x) => x != null && x.isNotEmpty).join(', ');
    if (cityRegion.isNotEmpty) parts.add(cityRegion);
    // Medium fallback: structured address lines before flat address
    if (parts.isEmpty) {
      if (trip.dropoffAddressLine1 != null) parts.add(trip.dropoffAddressLine1!);
      if (trip.dropoffAddressLine2 != null) parts.add(trip.dropoffAddressLine2!);
    }
    final displayText = parts.isNotEmpty
        ? parts.join(' · ')
        : trip.dropoffAddress;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.surfaceVariant,
        borderRadius: BorderRadius.circular(14),
      ),
      child: Row(
        children: [
          Icon(
            Icons.location_on_rounded,
            color: colors.success,
            size: 18,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('pickup_dropoff'),
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: colors.secondaryText,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  displayText,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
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

  /// Estimated price row with the amount highlighted in success green.
  Widget _buildEstimatedPriceRow(
    BuildContext context,
    AppSemanticColors colors,
    Trip trip,
  ) {
    return Row(
      children: [
        Icon(Icons.monetization_on_outlined, size: 18, color: colors.success),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            context.tr('pickup_estimated_price'),
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: colors.primaryText,
            ),
          ),
        ),
        Text(
          trip.estimatedPrice > 0
              ? 'ETB ${trip.estimatedPrice.toStringAsFixed(2)}'
              : '--',
          style: TextStyle(
            fontSize: 16,
            fontWeight: FontWeight.w900,
            color: colors.success,
          ),
        ),
      ],
    );
  }
}

class DashedBorderPainter extends CustomPainter {
  final Color color;
  DashedBorderPainter({required this.color});

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.5
      ..style = PaintingStyle.stroke;

    final rrect = RRect.fromRectAndRadius(
      Rect.fromLTWH(0, 0, size.width, size.height),
      const Radius.circular(20),
    );

    final path = Path()..addRRect(rrect);
    const double dashWidth = 8.0;
    const double dashGap = 5.0;

    for (final metric in path.computeMetrics()) {
      double distance = 0;
      while (distance < metric.length) {
        final end = (distance + dashWidth).clamp(0.0, metric.length);
        canvas.drawPath(metric.extractPath(distance, end), paint);
        distance += dashWidth + dashGap;
      }
    }
  }

  @override
  bool shouldRepaint(DashedBorderPainter oldDelegate) =>
      oldDelegate.color != color;
}
