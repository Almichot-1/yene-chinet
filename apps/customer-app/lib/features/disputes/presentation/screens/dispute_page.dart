import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../shared/utils/date_formatter.dart';
import '../../../home/models/shipment.dart';
import '../../data/dispute_repository.dart';
import '../../providers/dispute_provider.dart';

class DisputePage extends ConsumerStatefulWidget {
  final Shipment? shipment;

  const DisputePage({super.key, this.shipment});

  static const routeName = '/dispute';

  @override
  ConsumerState<DisputePage> createState() => _DisputePageState();
}

class _DisputePageState extends ConsumerState<DisputePage> {
  final _formKey = GlobalKey<FormState>();
  final TextEditingController _descriptionController = TextEditingController();

  DisputeReason _reason = DisputeReason.payment;
  Shipment? _selected;

  Shipment? get _shipment => widget.shipment ?? _selected;

  @override
  void initState() {
    super.initState();
    _selected = widget.shipment;
  }

  @override
  void dispose() {
    _descriptionController.dispose();
    super.dispose();
  }

  void _showError(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: context.appColors.danger,
      ),
    );
  }

  String _reasonLabel(DisputeReason reason) =>
      context.tr('settings.dispute.reason.${reason.key}');

  String _failureMessage(DisputeFailure failure) => switch (failure) {
    DisputeFailure.alreadyOpen => context.tr(
      'settings.dispute.error.alreadyOpen',
    ),
    DisputeFailure.windowClosed => context.tr(
      'settings.dispute.error.windowClosed',
    ),
    DisputeFailure.notYourTrip => context.tr(
      'settings.dispute.error.notYourTrip',
    ),
    DisputeFailure.invalid => context.tr('settings.dispute.error.invalid'),
    DisputeFailure.network => context.tr('settings.dispute.error.network'),
    DisputeFailure.unknown => context.tr('settings.dispute.error.unknown'),
  };

  Future<void> _submit() async {
    final shipment = _shipment;
    if (shipment == null) return;
    if (!_formKey.currentState!.validate()) return;
    final tripId = shipment.tripId;
    if (tripId == null || tripId.isEmpty) {
      // No trip means no endpoint to call; a shipment can still exist while
      // matching, before a Trip row exists.
      _showError(context.tr('settings.dispute.error.notYourTrip'));
      return;
    }
    if (!mounted) return;

    final messenger = ScaffoldMessenger.of(context);
    final created = await ref
        .read(disputeSubmitProvider.notifier)
        .submit(
          tripId: tripId,
          orderId: shipment.id,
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

    await showDialog<void>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(context.tr('settings.dispute.submitted.title')),
        content: Text(context.tr('settings.dispute.submitted.desc')),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: Text(context.tr('general.ok')),
          ),
        ],
      ),
    );

    if (!mounted) return;
    // The picker path must return to Settings rather than linger on a spent
    // form; the single-trip path pops back to the trip it came from.
    if (widget.shipment == null && mounted) {
      Navigator.of(context).maybePop();
    }
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      appBar: AppBar(
        leading: IconButton(
          onPressed: () => Navigator.maybePop(context),
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          icon: Icon(Icons.arrow_back_rounded, color: appColors.accent),
        ),
        title: Text(
          context.tr('settings.dispute.title'),
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w700,
            fontSize: 18,
          ),
        ),
        centerTitle: true,
      ),
      body: widget.shipment != null
          ? SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: _buildForm(context, appColors),
            )
          : _buildPicker(context, appColors),
    );
  }

  Widget _buildPicker(BuildContext context, AppSemanticColors appColors) {
    final shipments = ref.watch(disputableShipmentsProvider);

    return shipments.when(
      loading: () =>
          Center(child: CircularProgressIndicator(color: appColors.accent)),
      error: (_, _) => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            context.tr('settings.dispute.error.unknown'),
            textAlign: TextAlign.center,
            style: TextStyle(color: appColors.secondaryText),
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
                    color: appColors.secondaryText,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    context.tr('settings.dispute.empty.title'),
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontWeight: FontWeight.w700,
                      fontSize: 16,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    context.tr('settings.dispute.empty.desc'),
                    textAlign: TextAlign.center,
                    style: TextStyle(color: appColors.secondaryText),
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
              context.tr('settings.dispute.picker.title'),
              style: TextStyle(
                color: appColors.secondaryText,
                fontSize: 13,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 12),
            ...items.map(
              (shipment) => Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: _ShipmentPickerTile(
                  shipment: shipment,
                  colors: appColors,
                  onTap: () => setState(() => _selected = shipment),
                ),
              ),
            ),
            const SizedBox(height: 8),
            _buildForm(context, appColors),
          ],
        );
      },
    );
  }

  Widget _buildForm(BuildContext context, AppSemanticColors appColors) {
    final shipment = _shipment;
    final isSubmitting = ref.watch(
      disputeSubmitProvider.select((s) => s.isSubmitting),
    );

    if (shipment == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            context.tr('settings.dispute.picker.hint'),
            textAlign: TextAlign.center,
            style: TextStyle(color: appColors.secondaryText),
          ),
        ),
      );
    }

    return Form(
      key: _formKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (widget.shipment == null) ...[
            _SelectedTripBanner(
              shipment: shipment,
              colors: appColors,
              onChange: () => setState(() => _selected = null),
            ),
            const SizedBox(height: 16),
          ],
          const SizedBox(height: 8),
          Text(
            context.tr('settings.dispute.reason'),
            style: TextStyle(
              color: appColors.secondaryText,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 8),
          InputDecorator(
            decoration: InputDecoration(
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
                borderSide: BorderSide(color: appColors.outline),
              ),
              contentPadding: const EdgeInsets.symmetric(
                horizontal: 12,
                vertical: 4,
              ),
            ),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<DisputeReason>(
                // The enum is the value; only its label is localized. Storing
                // the label would send display text as the wire `reason`.
                value: _reason,
                isExpanded: true,
                dropdownColor: appColors.surface,
                style: TextStyle(color: appColors.primaryText),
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
            context.tr('settings.dispute.description'),
            style: TextStyle(
              color: appColors.secondaryText,
              fontSize: 13,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 8),
          TextFormField(
            controller: _descriptionController,
            enabled: !isSubmitting,
            minLines: 4,
            maxLines: 6,
            maxLength: 1000,
            style: TextStyle(color: appColors.primaryText),
            decoration: InputDecoration(
              hintText: context.tr('settings.dispute.description.hint'),
              hintStyle: TextStyle(color: appColors.secondaryText),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(12),
              ),
            ),
            validator: (v) {
              final text = v?.trim() ?? '';
              if (text.isEmpty) {
                return context.tr('settings.dispute.description.error');
              }
              // Mirrors the backend's 5-character minimum so the failure is
              // caught inline rather than as a 422 round trip.
              if (text.length < 5) {
                return context.tr('settings.dispute.description.tooShort');
              }
              return null;
            },
          ),
          const SizedBox(height: 20),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: appColors.primaryAction,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              onPressed: isSubmitting ? null : _submit,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 14),
                child: isSubmitting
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
                    : Text(
                        context.tr('settings.dispute.submit'),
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

class _ShipmentPickerTile extends StatelessWidget {
  final Shipment shipment;
  final AppSemanticColors colors;
  final VoidCallback onTap;

  const _ShipmentPickerTile({
    required this.shipment,
    required this.colors,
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
                    '${shipment.origin} → ${shipment.destination}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: colors.primaryText,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    formatDualCalendarDateOnly(shipment.date),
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
  final Shipment shipment;
  final AppSemanticColors colors;
  final VoidCallback onChange;

  const _SelectedTripBanner({
    required this.shipment,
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
                  context.tr('settings.dispute.picker.selected'),
                  style: TextStyle(color: colors.secondaryText, fontSize: 12),
                ),
                const SizedBox(height: 2),
                Text(
                  '${shipment.origin} → ${shipment.destination}',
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
          TextButton(
            onPressed: onChange,
            child: Text(context.tr('settings.dispute.picker.change')),
          ),
        ],
      ),
    );
  }
}
