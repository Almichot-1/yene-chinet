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
import '../../../../core/theme/app_theme_tokens.dart';
import '../../data/driver_repository.dart';
import '../../models/trip.dart';
import '../../providers/job_provider.dart';
import '../../providers/trip_provider.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/utils/image_compressor.dart';

class DropoffConfirmationScreen extends ConsumerStatefulWidget {
  final String? tripId;

  const DropoffConfirmationScreen({super.key, this.tripId});

  @override
  ConsumerState<DropoffConfirmationScreen> createState() =>
      _DropoffConfirmationScreenState();
}

class _DropoffConfirmationScreenState
    extends ConsumerState<DropoffConfirmationScreen> {
  List<Uint8List> _pickedImages = [];

  final List<String> _confirmedImageUrls = [];
  final ImagePicker _imagePicker = ImagePicker();
  bool _isUploading = false;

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
      setState(() => _isUploading = false);
      final message = NetworkErrorMapper.isNetworkFailure(e)
          ? context.tr(NetworkErrorMapper.keyFor(e))
          : context.tr('pickup_camera_error');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message)),
      );
    }
  }

  Future<void> _confirmDelivery() async {
    if (_pickedImages.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('dropoff_take_photo_first'))),
      );
      return;
    }

    if (!await isOnlineNow(ref)) {
      if (!mounted) return;
      showRetrySnackBar(
        context,
        message: context.tr('common_offline'),
        onRetry: _confirmDelivery,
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
          fileName: 'delivery_${DateTime.now().millisecondsSinceEpoch}.jpg',
          bytes: _pickedImages[i],
          presignPath: '/trips/$proofTripId/uploads',
          extra: const {'purpose': 'DELIVERY'},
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

      final result = await activeTrip.confirmDelivery(trip.id, imageUrls);
      if (result == null) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('dropoff_failed_confirm'))),
        );
        return;
      }

      if (!mounted) return;
      // Invalidate the Accepted jobs cache so the delivered job disappears
      // from the Accepted tab immediately without needing a manual refresh.
      ref.invalidate(jobsByStatusProvider('accepted'));
      Navigator.pushReplacementNamed(
        context,
        AppRoutes.deliveryPendingConfirmation,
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
          onRetry: _confirmDelivery,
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
          const BrandedHeader(
              child: PageHeader(titleKey: 'dropoff_confirm_delivery_title')),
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
                              padding: const EdgeInsets.symmetric(horizontal: 24.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: colors.selectedSurface,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.location_on_rounded,
                    size: 14,
                    color: colors.primaryAction,
                  ),
                  const SizedBox(width: 6),
                  Text(
                    context.tr('dropoff_arrived_destination'),
                    style: TextStyle(
                      color: colors.primaryAction,
                      fontWeight: FontWeight.w800,
                      fontSize: 10,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            Text(
              context.tr('dropoff_id').replaceAll('{id}', (trip?.shipmentId.isNotEmpty == true ? trip!.shipmentId.substring(0, trip.shipmentId.length.clamp(0, 4)).toUpperCase() : null) ?? '--'),
              style: TextStyle(
                fontSize: 28,
                fontWeight: FontWeight.w900,
                color: colors.primaryText,
              ),
            ),
            const SizedBox(height: 4),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  Icons.location_on_rounded,
                  size: 14,
                  color: colors.danger,
                ),
                const SizedBox(width: 6),
                Text(
                  trip?.dropoffAddress ?? context.tr('dropoff_destination_default'),
                  style: TextStyle(
                    color: colors.danger,
                    fontWeight: FontWeight.w800,
                    fontSize: 10,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 32),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  context.tr('dropoff_upload_photo'),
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
                    color: Colors.red[50],
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(
                    context.tr('common_required'),
                    style: TextStyle(
                      color: Colors.red[700],
                      fontWeight: FontWeight.w800,
                      fontSize: 10,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            // Photo Upload Area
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
                  border: Border.all(color: colors.outline),
                ),
                child: Column(
                  children: [
                    if (_pickedImages.isEmpty)
                      Center(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(
                              Icons.add_a_photo_outlined,
                              color: colors.accent,
                              size: 30,
                            ),
                            const SizedBox(height: 8),
                            Text(
                              context.tr('dropoff_take_photos_hint'),
                              style: TextStyle(
                                color: colors.primaryAction,
                                fontWeight: FontWeight.w800,
                                fontSize: 15,
                              ),
                              overflow: TextOverflow.ellipsis,
                            ),
                            const SizedBox(height: 4),
                            Text(
                              context.tr('pickup_tap_camera'),
                              style: TextStyle(
                                color: colors.secondaryText,
                                fontSize: 11,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ],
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
              onPressed: _isUploading ? null : _confirmDelivery,
              icon: _isUploading
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                      ),
                    )
                  : const Icon(Icons.check_circle_rounded, size: 20),
              label: Text(
                _isUploading ? context.tr('pickup_confirming') : context.tr('dropoff_confirm_delivery'),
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
                shadowColor: colors.primaryAction.withOpacity(0.3),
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

  Widget _buildUploadBox(String title, String subtitle, VoidCallback onTap) {
    final colors = context.appColors;
    return GestureDetector(
      onTap: onTap,
      child: Container(
        width: double.infinity,
        height: 140,
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: BorderRadius.circular(20),
          border: Border.all(color: colors.outline),
        ),
        child: Center(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                Icons.add_a_photo_outlined,
                color: colors.accent,
                size: 30,
              ),
              const SizedBox(height: 8),
              Text(
                title,
                style: TextStyle(
                  color: colors.primaryAction,
                  fontWeight: FontWeight.w800,
                  fontSize: 15,
                ),
                overflow: TextOverflow.ellipsis,
              ),
              const SizedBox(height: 4),
              Text(
                subtitle,
                style: TextStyle(
                  color: colors.secondaryText,
                  fontSize: 11,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
