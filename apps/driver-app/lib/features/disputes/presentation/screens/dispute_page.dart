import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../home/models/trip.dart';
import '../../../home/providers/trip_provider.dart';
import '../../data/dispute_repository.dart';
import '../../providers/dispute_provider.dart';

class DisputePage extends ConsumerStatefulWidget {
  /// When set, the page is locked to this trip and the picker is skipped.
  ///
  /// Mirrors the customer app's `DisputePage({Shipment? shipment})`. The
  /// driver used to read `activeTripProvider` instead, which is in-memory state
  /// that is null outside a live trip screen — so a driver could not dispute a
  /// finished trip at all, which is exactly when payment problems surface.
  final String? tripId;

  const DisputePage({super.key, this.tripId});

  static const routeName = '/dispute';

  @override
  ConsumerState<DisputePage> createState() => _DisputePageState();
}

class _DisputePageState extends ConsumerState<DisputePage> {
  final _formKey = GlobalKey<FormState>();
  final TextEditingController _descriptionController = TextEditingController();

  DisputeReason _reason = DisputeReason.payment;

  /// Trip chosen from the picker. Ignored when [DisputePage.tripId] is set,
  /// which locks the page to that trip instead.
  Trip? _selectedTrip;

  bool get _isTripLocked => widget.tripId != null;

  String? get _effectiveTripId => widget.tripId ?? _selectedTrip?.id;

  @override
  void dispose() {
    _descriptionController.dispose();
    super.dispose();
  }

  String _reasonLabel(DisputeReason reason) =>
      context.tr('dispute_reason_${reason.key}');

  String _failureMessage(DisputeFailure failure) => switch (failure) {
    DisputeFailure.alreadyOpen => context.tr('dispute_error_already_open'),
    DisputeFailure.windowClosed => context.tr('dispute_error_window_closed'),
    DisputeFailure.notYourTrip => context.tr('dispute_error_not_your_trip'),
    DisputeFailure.invalid => context.tr('dispute_error_invalid'),
    // Reuse the app-wide connectivity/generic keys rather than dispute-specific
    // copies of the same sentence.
    DisputeFailure.network => context.tr('common_check_connection'),
    DisputeFailure.unknown => context.tr('common_error'),
  };

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;

    final tripId = _effectiveTripId;
    // The form is only rendered once a trip is chosen, so this is a guard
    // rather than a user-facing error path.
    if (tripId == null) return;
    if (!mounted) return;

    final messenger = ScaffoldMessenger.of(context);
    final created = await ref
        .read(disputeSubmitProvider.notifier)
        .submit(
          tripId: tripId,
          reason: _reason,
          description: _descriptionController.text,
        );

    if (!mounted) return;

    final failure = ref.read(disputeSubmitProvider).failure;
    if (!created) {
      if (failure != null) {
        messenger.showSnackBar(
          SnackBar(
            content: Text(_failureMessage(failure)),
            backgroundColor: context.appColors.danger,
          ),
        );
      }
      return;
    }

    _formKey.currentState!.reset();
    _descriptionController.clear();

    if (!mounted) return;
    showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        backgroundColor: context.appColors.surface,
        title: Text(
          context.tr('dispute_submitted_title'),
          style: TextStyle(color: context.appColors.primaryText),
        ),
        content: Text(
          context.tr('dispute_submitted_body'),
          style: TextStyle(color: context.appColors.secondaryText),
        ),
        actions: [
          TextButton(
            onPressed: () {
              Navigator.of(dialogContext).pop();
              Navigator.of(dialogContext).pop();
            },
            child: Text(
              context.tr('dispute_ok'),
              style: TextStyle(color: context.appColors.primaryAction),
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      appBar: AppBar(title: Text(context.tr('dispute_title'))),
      body: _isTripLocked
          ? SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: _buildForm(colors),
            )
          : _buildPicker(colors),
    );
  }

  Widget _buildPicker(AppSemanticColors colors) {
    final trips = ref.watch(disputableTripsProvider);

    return trips.when(
      loading: () =>
          Center(child: CircularProgressIndicator(color: colors.accent)),
      error: (_, _) => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            context.tr('dispute_error_unknown'),
            textAlign: TextAlign.center,
            style: TextStyle(color: colors.secondaryText),
          ),
        ),
      ),
      data: (items) {
        if (items.isEmpty) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    Icons.verified_user_outlined,
                    size: 48,
                    color: colors.secondaryText,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    context.tr('dispute_picker_empty_title'),
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: colors.primaryText,
                      fontWeight: FontWeight.w700,
                      fontSize: 16,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    context.tr('dispute_picker_empty_desc'),
                    textAlign: TextAlign.center,
                    style: TextStyle(color: colors.secondaryText),
                  ),
                ],
              ),
            ),
          );
        }

        return ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(
              context.tr('dispute_picker_title'),
              style: TextStyle(
                color: colors.secondaryText,
                fontSize: 13,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 12),
            ...items.map(
              (trip) => Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: _TripPickerTile(
                  trip: trip,
                  colors: colors,
                  selected: _selectedTrip?.id == trip.id,
                  onTap: () => setState(() => _selectedTrip = trip),
                ),
              ),
            ),
            const SizedBox(height: 8),
            _buildForm(colors),
          ],
        );
      },
    );
  }

  Widget _buildForm(AppSemanticColors colors) {
    final isSubmitting = ref.watch(
      disputeSubmitProvider.select((s) => s.isSubmitting),
    );

    if (_effectiveTripId == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            context.tr('dispute_picker_hint'),
            textAlign: TextAlign.center,
            style: TextStyle(color: colors.secondaryText),
          ),
        ),
      );
    }

    // In locked mode the trip was supplied by the caller, so resolve it to show
    // which trip is being disputed. A failure here must not block submission,
    // so the banner is simply omitted.
    final lockedTrip = _isTripLocked
        ? ref.watch(tripDetailProvider(widget.tripId!)).asData?.value
        : null;
    final bannerTrip = _selectedTrip ?? lockedTrip;

    return Form(
      key: _formKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (bannerTrip != null) ...[
            _SelectedTripBanner(
              trip: bannerTrip,
              colors: colors,
              // Locked to this trip by the caller, so there is nothing to
              // switch to.
              onChange: _isTripLocked
                  ? null
                  : () => setState(() => _selectedTrip = null),
            ),
            const SizedBox(height: 16),
          ],
          const SizedBox(height: 8),
          Text(
            context.tr('dispute_reason_label'),
            style: TextStyle(
              color: colors.secondaryText,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 8),
          InputDecorator(
            decoration: InputDecoration(
              border: OutlineInputBorder(
                borderSide: BorderSide(color: colors.outline),
              ),
              enabledBorder: OutlineInputBorder(
                borderSide: BorderSide(color: colors.outline),
              ),
              focusedBorder: OutlineInputBorder(
                borderSide: BorderSide(color: colors.primaryAction, width: 2),
              ),
              errorBorder: const OutlineInputBorder(
                borderSide: BorderSide(color: Colors.red, width: 1.5),
              ),
              focusedErrorBorder: const OutlineInputBorder(
                borderSide: BorderSide(color: Colors.red, width: 2),
              ),
            ),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<DisputeReason>(
                // The enum is the value; only its label is localized. Sending
                // the label would send display text as the wire `reason`.
                dropdownColor: colors.surface,
                style: TextStyle(color: colors.primaryText),
                value: _reason,
                isExpanded: true,
                items: DisputeReason.values
                    .map(
                      (r) => DropdownMenuItem(
                        value: r,
                        child: Text(_reasonLabel(r)),
                      ),
                    )
                    .toList(),
                onChanged: isSubmitting
                    ? null
                    : (v) => setState(() => _reason = v ?? _reason),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Text(
            context.tr('dispute_description_label'),
            style: TextStyle(
              color: colors.secondaryText,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 8),
          TextFormField(
            controller: _descriptionController,
            enabled: !isSubmitting,
            style: TextStyle(color: colors.primaryText),
            decoration: InputDecoration(
              hintText: context.tr('dispute_description_hint'),
              hintStyle: TextStyle(
                color: colors.secondaryText.withValues(alpha: 0.5),
              ),
              border: OutlineInputBorder(
                borderSide: BorderSide(color: colors.outline),
              ),
              enabledBorder: OutlineInputBorder(
                borderSide: BorderSide(color: colors.outline),
              ),
              focusedBorder: OutlineInputBorder(
                borderSide: BorderSide(color: colors.primaryAction, width: 2),
              ),
              errorBorder: const OutlineInputBorder(
                borderSide: BorderSide(color: Colors.red, width: 1.5),
              ),
              focusedErrorBorder: const OutlineInputBorder(
                borderSide: BorderSide(color: Colors.red, width: 2),
              ),
            ),
            minLines: 4,
            maxLines: 6,
            maxLength: 1000,
            validator: (v) {
              final text = v?.trim() ?? '';
              if (text.isEmpty) {
                return context.tr('dispute_description_error');
              }
              // Mirrors the backend's 5-character minimum so the failure is
              // caught inline rather than as a 422 round trip.
              if (text.length < 5) {
                return context.tr('dispute_description_too_short');
              }
              return null;
            },
          ),
          const SizedBox(height: 20),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: colors.primaryAction,
                foregroundColor: Colors.white,
              ),
              onPressed: isSubmitting ? null : _submit,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 14),
                child: isSubmitting
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.5,
                          color: Colors.white,
                        ),
                      )
                    : Text(
                        context.tr('dispute_submit'),
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Best available pickup/destination label pair for a trip.
String tripRouteLabel(Trip trip) {
  final from = trip.pickupLabel ?? trip.pickupCity ?? trip.pickupAddress;
  final to = trip.dropoffLabel ?? trip.dropoffCity ?? trip.dropoffAddress;
  return '$from → $to';
}

class _TripPickerTile extends StatelessWidget {
  final Trip trip;
  final AppSemanticColors colors;
  final bool selected;
  final VoidCallback onTap;

  const _TripPickerTile({
    required this.trip,
    required this.colors,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(12),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: BorderRadius.circular(12),
          // The selected tile is outlined in the action colour so the driver can
          // see which trip the form will be filed against.
          border: Border.all(
            color: selected ? colors.accent : colors.outline,
            width: selected ? 2 : 1,
          ),
        ),
        child: Row(
          children: [
            Icon(Icons.local_shipping_outlined, color: colors.accent),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    tripRouteLabel(trip),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: colors.primaryText,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    '${DateFormatter.formatDate(trip.createdAt, context)}'
                    ' · ${trip.estimatedPrice.toStringAsFixed(0)} ETB',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: colors.secondaryText, fontSize: 12),
                  ),
                ],
              ),
            ),
            Icon(Icons.chevron_right_rounded, color: colors.secondaryText),
          ],
        ),
      ),
    );
  }
}

class _SelectedTripBanner extends StatelessWidget {
  final Trip trip;
  final AppSemanticColors colors;

  /// Null when the page is locked to this trip by the caller, which removes
  /// the option to switch to a different trip.
  final VoidCallback? onChange;

  const _SelectedTripBanner({
    required this.trip,
    required this.colors,
    required this.onChange,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: colors.outline),
      ),
      child: Row(
        children: [
          Icon(Icons.local_shipping_outlined, color: colors.accent),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('dispute_picker_selected'),
                  style: TextStyle(color: colors.secondaryText, fontSize: 12),
                ),
                const SizedBox(height: 2),
                Text(
                  tripRouteLabel(trip),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: colors.primaryText,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ),
          if (onChange != null)
            TextButton(
              onPressed: onChange,
              child: Text(context.tr('dispute_picker_change')),
            ),
        ],
      ),
    );
  }
}
