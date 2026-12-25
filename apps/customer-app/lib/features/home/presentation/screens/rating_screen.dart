import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../models/shipment.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../models/shipment_flow_step.dart';
import '../../data/shipment_repository.dart';
import '../../../auth/providers/auth_provider.dart';
import '../widgets/shipment_stepper.dart';

class RatingScreen extends ConsumerStatefulWidget {
  final Shipment shipment;

  const RatingScreen({super.key, required this.shipment});

  @override
  ConsumerState<RatingScreen> createState() => _RatingScreenState();
}

class _RatingScreenState extends ConsumerState<RatingScreen> {
  int _overallRating = 4;
  int _punctualityRating = 5;
  int _cargoSafetyRating = 4;
  bool _isSubmitting = false;
  final TextEditingController _feedbackController = TextEditingController();

  @override
  void dispose() {
    _feedbackController.dispose();
    super.dispose();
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
            const BrandedHeader(child: PageHeader(titleKey: 'rating.title')),
            // ── Sticky stepper ───────────────────────────────────────────
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 8),
              child: ShipmentStepper(currentStep: ShipmentFlowStep.rating),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: 18,
                  vertical: 18,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      context.tr('rating.heading'),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 26,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      context.tr('rating.description'),
                      style: TextStyle(
                        color: appColors.secondaryText,
                        fontSize: 14,
                      ),
                    ),
                    const SizedBox(height: 24),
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
                              Container(
                                width: 54,
                                height: 54,
                                decoration: BoxDecoration(
                                  color: appColors.surfaceVariant,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: Icon(
                                  Icons.person,
                                  size: 26,
                                  color: appColors.primaryAction,
                                ),
                              ),
                              const SizedBox(width: 14),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      widget.shipment.driverName,
                                      style: TextStyle(
                                        color: appColors.primaryText,
                                        fontSize: 16,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      widget.shipment.localizedTruckType(
                                        context,
                                      ),
                                      style: TextStyle(
                                        color: appColors.secondaryText,
                                        fontSize: 13,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 12,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: appColors.surfaceVariant,
                                  borderRadius: BorderRadius.circular(18),
                                ),
                                child: Text(
                                  context
                                      .tr('shipments.status.completed')
                                      .toUpperCase(),
                                  style: TextStyle(
                                    color: appColors.success,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 24),
                          Text(
                            context.tr('rating.overallService'),
                            style: TextStyle(
                              color: appColors.primaryText,
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 12),
                          _StarRating(
                            appColors: appColors,
                            rating: _overallRating,
                            onRatingUpdate: (rating) =>
                                setState(() => _overallRating = rating),
                          ),
                          const SizedBox(height: 24),
                          _buildSubRating(
                            appColors,
                            context.tr('rating.punctuality'),
                            _punctualityRating,
                            (rating) =>
                                setState(() => _punctualityRating = rating),
                          ),
                          const SizedBox(height: 18),
                          _buildSubRating(
                            appColors,
                            context.tr('rating.cargoSafety'),
                            _cargoSafetyRating,
                            (rating) =>
                                setState(() => _cargoSafetyRating = rating),
                          ),
                          const SizedBox(height: 22),
                          Text(
                            context.tr('rating.additionalFeedback'),
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 10),
                          TextField(
                            controller: _feedbackController,
                            maxLines: 4,
                            decoration: InputDecoration(
                              hintText: context.tr('rating.feedbackHint'),
                              filled: true,
                              fillColor: appColors.surfaceVariant,
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(18),
                                borderSide: BorderSide.none,
                              ),
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 16,
                                vertical: 16,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 24),
                    ElevatedButton(
                      onPressed: _isSubmitting ? null : _handleSubmit,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: appColors.primaryAction,
                        padding: const EdgeInsets.symmetric(vertical: 18),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(18),
                        ),
                      ),
                      child: _isSubmitting
                          ? const SizedBox(
                              height: 22,
                              width: 22,
                              child: CircularProgressIndicator(
                                strokeWidth: 2.5,
                                color: Colors.white,
                              ),
                            )
                          : Text(
                              context.tr('rating.submitFeedback'),
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                    ),
                    const SizedBox(height: 16),
                    TextButton(
                      onPressed: () {
                        Navigator.pushNamedAndRemoveUntil(
                          context,
                          '/home',
                          (route) => false,
                        );
                      },
                      child: Text(
                        context.tr('rating.skipForNow'),
                        style: TextStyle(
                          color: appColors.secondaryText,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    const SizedBox(height: 24),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _handleSubmit() async {
    final shipmentId = widget.shipment.id;
    if (shipmentId.isEmpty) {
      // No shipment ID — just navigate home
      if (mounted) {
        Navigator.pushNamedAndRemoveUntil(context, '/home', (route) => false);
      }
      return;
    }

    setState(() => _isSubmitting = true);
    try {
      final repository = ref.read(shipmentRepositoryProvider);
      final authNotifier = ref.read(authProvider.notifier);
      final token = await authNotifier.getValidAccessToken();

      final success = await repository.submitRating(
        accessToken: token ?? '',
        shipmentId: shipmentId,
        overallRating: _overallRating,
        punctualityRating: _punctualityRating,
        cargoSafetyRating: _cargoSafetyRating,
        feedback: _feedbackController.text.isNotEmpty
            ? _feedbackController.text
            : null,
      );

      if (mounted) {
        if (success) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(context.tr('rating.thankYou'))),
          );
          Navigator.pushNamedAndRemoveUntil(context, '/home', (route) => false);
        } else {
          setState(() => _isSubmitting = false);
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(context.tr('shipment.status.confirmError'))),
          );
        }
      }
    } catch (e) {
      if (kDebugMode) debugPrint('submitRating error: $e');
      if (mounted) {
        setState(() => _isSubmitting = false);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('shipment.status.confirmError'))),
        );
      }
    }
  }

  Widget _buildSubRating(
    AppSemanticColors appColors,
    String label,
    int rating,
    ValueChanged<int> onRatingUpdate,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(
            color: appColors.primaryText,
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 10),
        _StarRating(
          appColors: appColors,
          rating: rating,
          onRatingUpdate: onRatingUpdate,
        ),
      ],
    );
  }
}

class _StarRating extends StatelessWidget {
  final AppSemanticColors appColors;
  final int rating;
  final ValueChanged<int> onRatingUpdate;

  const _StarRating({
    required this.appColors,
    required this.rating,
    required this.onRatingUpdate,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      children: List.generate(5, (index) {
        final fill = index < rating;
        return IconButton(
          icon: Icon(
            fill ? Icons.star : Icons.star_border,
            color: appColors.accent,
          ),
          onPressed: () => onRatingUpdate(index + 1),
          splashRadius: 20,
          padding: const EdgeInsets.all(0),
        );
      }),
    );
  }
}
