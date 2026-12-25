import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../models/booking.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../shared/utils/date_formatter.dart';
import '../../data/shipment_repository.dart';
import '../../../auth/providers/auth_provider.dart';
import 'driver_status_screen.dart';
import 'scheduled_waiting_screen.dart';

class PaymentSuccessScreen extends ConsumerStatefulWidget {
  final Booking booking;

  const PaymentSuccessScreen({super.key, required this.booking});

  @override
  ConsumerState<PaymentSuccessScreen> createState() => _PaymentSuccessScreenState();
}

class _PaymentSuccessScreenState extends ConsumerState<PaymentSuccessScreen> {
  bool _isAutoAssigning = false;

  Future<void> _handleAutoAssign() async {
    if (_isAutoAssigning) return;
    setState(() => _isAutoAssigning = true);

    try {
      final authNotifier = ref.read(authProvider.notifier);
      final accessToken = await authNotifier.getValidAccessToken();
      if (accessToken == null || accessToken.isEmpty) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('error.notAuthenticated'))),
        );
        return;
      }

      final shipmentId = widget.booking.shipmentId;
      if (shipmentId.isEmpty) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('shipment.idNotFound'))),
        );
        return;
      }

      final repository = ref.read(shipmentRepositoryProvider);
      final result = await repository.startMatching(
        accessToken: accessToken,
        shipmentId: shipmentId,
      );

      final outcome = result['outcome']?.toString() ?? '';
      final responseStatus = result['status']?.toString() ?? '';
      if (outcome.toLowerCase() == 'halted') {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(context.tr('matching.startFailed')),
          ),
        );
        return;
      }

      if (!mounted) return;
      if (widget.booking.isScheduled) {
        Navigator.pushReplacement(
          context,
          MaterialPageRoute(
            builder: (context) => ScheduledWaitingScreen(
              booking: widget.booking,
              initialStatus: responseStatus.isNotEmpty ? responseStatus : null,
            ),
          ),
        );
      } else {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (context) => DriverStatusScreen(
              booking: widget.booking,
              initialStatus: responseStatus.isNotEmpty ? responseStatus : null,
            ),
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(NetworkErrorMapper.localize(e, tr: context.tr))),
      );
    } finally {
      if (mounted) setState(() => _isAutoAssigning = false);
    }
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
            const BrandedHeader(
              child: PageHeader(
                titleKey: 'payment.success.heading',
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 18),
                child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Center(
                        child: Container(
                          width: 84,
                          height: 84,
                          decoration: BoxDecoration(
                            color: appColors.success.withValues(alpha: 0.12),
                            shape: BoxShape.circle,
                          ),
                          child: Center(
                            child: Icon(
                              Icons.check_circle,
                              color: appColors.success,
                              size: 44,
                            ),
                          ),
                        ),
                      ),

                      const SizedBox(height: 12),
                      if (widget.booking.isScheduled)
                        Container(
                          padding: const EdgeInsets.all(16),
                          margin: const EdgeInsets.only(bottom: 12),
                          decoration: BoxDecoration(
                            color: appColors.accent.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(
                              color: appColors.accent.withValues(alpha: 0.3),
                            ),
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Icon(
                                Icons.schedule,
                                color: appColors.accent,
                                size: 22,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      context.tr('driver.status.scheduledPickup'),
                                      style: TextStyle(
                                        color: appColors.primaryText,
                                        fontSize: 14,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      _formattedPickupDate(),
                                      style: TextStyle(
                                        color: appColors.accent,
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                      if (_isUnder3HourThreshold())
                        Container(
                          padding: const EdgeInsets.all(16),
                          margin: const EdgeInsets.only(bottom: 12),
                          decoration: BoxDecoration(
                            color: appColors.danger.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(16),
                            border: Border.all(
                              color: appColors.danger.withValues(alpha: 0.3),
                            ),
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Icon(
                                Icons.warning_amber_rounded,
                                color: appColors.danger,
                                size: 22,
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Text(
                                  context.tr('matching.instantNote'),
                                  style: TextStyle(
                                    color: appColors.primaryText,
                                    fontSize: 13,
                                    height: 1.4,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      Container(
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: appColors.accent.withValues(alpha: 0.08),
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(
                            color: appColors.accent.withValues(alpha: 0.3),
                          ),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Icon(
                              Icons.shield_outlined,
                              color: appColors.accent,
                              size: 22,
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Text(
                                context.tr('payment.success.escrowHeld').replaceAll('{amount}', widget.booking.total),
                                style: TextStyle(
                                  color: appColors.primaryText,
                                  fontSize: 13,
                                  height: 1.4,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 20),
                      Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          color: appColors.surface,
                          borderRadius: BorderRadius.circular(24),
                          boxShadow: const [
                            BoxShadow(
                              color: Color.fromRGBO(0, 0, 0, 0.06),
                              blurRadius: 20,
                              offset: Offset(0, 10),
                            ),
                          ],
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              context.tr('payment.success.shipmentSummary'),
                              style: TextStyle(
                                color: appColors.primaryText,
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 18),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('payment.success.requestNo'),
                              value: widget.booking.id,
                            ),
                            const SizedBox(height: 12),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('shipments.fields.from'),
                              value: widget.booking.pickup,
                            ),
                            const SizedBox(height: 12),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('shipments.fields.to'),
                              value: widget.booking.dropoff,
                            ),
                            const SizedBox(height: 12),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('price.estimate.cargoType'),
                              value: widget.booking.cargoType,
                            ),
                            const SizedBox(height: 12),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('shipments.fields.weight'),
                              value: widget.booking.weight,
                            ),
                            const SizedBox(height: 18),
                            Divider(color: appColors.outline, thickness: 1.2),
                            const SizedBox(height: 18),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('payment.subtotal'),
                              value: widget.booking.subtotal,
                            ),
                            const SizedBox(height: 12),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('payment.taxes'),
                              value: widget.booking.taxes,
                            ),
                            const SizedBox(height: 16),
                            Divider(color: appColors.outline, thickness: 1.2),
                            const SizedBox(height: 16),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('payment.total'),
                              value: widget.booking.total,
                              valueColor: appColors.primaryAction,
                              bold: true,
                            ),
                            const SizedBox(height: 12),
                            _SummaryRow(
                              appColors: appColors,
                              label: context.tr('payment.success.paymentMethod'),
                              value: context.tr(widget.booking.paymentMethod == PaymentMethod.bank
                                  ? 'payment.method.bank'
                                  : widget.booking.paymentMethod == PaymentMethod.mobileMoney
                                      ? 'payment.method.mobile'
                                      : 'payment.method.cash'),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 20),
                      Row(
                        children: [
                          Expanded(
                            child: ElevatedButton.icon(
                              onPressed: _isAutoAssigning ? null : _handleAutoAssign,
                              icon: _isAutoAssigning
                                  ? const SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: Colors.white,
                                      ),
                                    )
                                  : Icon(Icons.auto_awesome, color: appColors.accent),
                              label: Text(
                                _isAutoAssigning
                                    ? context.tr('matching.starting')
                                    : context.tr('matching.autoAssignDriver'),
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              style: ElevatedButton.styleFrom(
                                backgroundColor: appColors.primaryAction,
                                padding: const EdgeInsets.symmetric(vertical: 16),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(18),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: () {
                                Navigator.pushNamed(
                                  context,
                                  '/driver_matching',
                                  arguments: widget.booking,
                                );
                              },
                              icon: Icon(Icons.person_search_outlined, color: appColors.primaryAction),
                              label: Text(
                                context.tr('matching.chooseDriver'),
                                style: TextStyle(
                                  color: appColors.primaryAction,
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              style: OutlinedButton.styleFrom(
                                side: BorderSide(color: appColors.primaryAction),
                                padding: const EdgeInsets.symmetric(vertical: 16),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(18),
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      );
  }

  String _formattedPickupDate() {
    final iso = widget.booking.pickupScheduleIso;
    final str = widget.booking.pickupSchedule;
    DateTime? dt;
    if (iso != null && iso.isNotEmpty) {
      dt = DateTime.tryParse(iso);
    }
    if (dt == null && str != null && str.isNotEmpty) {
      dt = DateTime.tryParse(str);
    }
    if (dt == null) return str ?? '';
    return formatDualCalendar(dt);
  }

  bool _isUnder3HourThreshold() {
    if (!widget.booking.isScheduled) return false;

    final iso = widget.booking.pickupScheduleIso;
    final str = widget.booking.pickupSchedule;
    DateTime? parsed;
    if (iso != null && iso.isNotEmpty) {
      parsed = DateTime.tryParse(iso);
    }
    if (parsed == null && str != null && str.isNotEmpty) {
      parsed = DateTime.tryParse(str);
    }
    if (parsed == null) return false;
    return parsed.toUtc().difference(DateTime.now().toUtc()).inHours < 3;
  }
}

class _SummaryRow extends StatelessWidget {
  final AppSemanticColors appColors;
  final String label;
  final String value;
  final Color? valueColor;
  final bool bold;

  const _SummaryRow({
    required this.appColors,
    required this.label,
    required this.value,
    this.valueColor,
    this.bold = false,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: TextStyle(color: appColors.secondaryText, fontSize: 14),
        ),
        Flexible(
          child: Text(
            value,
            style: TextStyle(
              color: valueColor ?? appColors.primaryText,
              fontSize: bold ? 16 : 14,
              fontWeight: bold ? FontWeight.w800 : FontWeight.w700,
            ),
            textAlign: TextAlign.right,
          ),
        ),
      ],
    );
  }
}
