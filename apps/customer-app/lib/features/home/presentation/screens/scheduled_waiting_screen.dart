import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../models/booking.dart';
import '../../models/shipment.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../shared/utils/date_formatter.dart';
import '../../data/shipment_repository.dart';
import '../../../auth/providers/auth_provider.dart';
import '../widgets/shipment_stepper.dart';
import '../../models/shipment_flow_step.dart';
import '../../../../core/socket_events.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../providers/socket_provider.dart';
import 'main_screen.dart';

class ScheduledWaitingScreen extends ConsumerStatefulWidget {
  final Booking booking;
  final String? initialStatus;

  const ScheduledWaitingScreen({
    super.key,
    required this.booking,
    this.initialStatus,
  });

  @override
  ConsumerState<ScheduledWaitingScreen> createState() =>
      _ScheduledWaitingScreenState();
}

class _ScheduledWaitingScreenState
    extends ConsumerState<ScheduledWaitingScreen> {
  Timer? _countdownTimer;
  Duration _timeUntilPickup = Duration.zero;
  bool _isCancelling = false;
  bool _driverAssigned = false;
  String? _driverName;
  String? _vehicleInfo;
  double? _driverRating;

  @override
  void initState() {
    super.initState();
    if (Shipment.normalizeStatus(widget.initialStatus ?? '') ==
        'driver reserved') {
      _driverAssigned = true;
    }
    _updateCountdown();
    _countdownTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      _updateCountdown();
    });
    _setupSocketListeners();
  }

  void _updateCountdown() {
    final iso = widget.booking.pickupScheduleIso;
    final str = widget.booking.pickupSchedule;
    DateTime? pickupTime;
    if (iso != null && iso.isNotEmpty) {
      pickupTime = DateTime.tryParse(iso);
    }
    if (pickupTime == null && str != null && str.isNotEmpty) {
      pickupTime = DateTime.tryParse(str);
    }
    if (pickupTime == null) return;
    final remaining = pickupTime.difference(DateTime.now());
    setState(() {
      _timeUntilPickup = remaining;
    });
  }

  /// `order.status` ASSIGNED replaces `driver:assigned` (driver details are
  /// loaded with the order); `trip.status` DRIVER_EN_ROUTE replaces
  /// `trip:activated`. The old `emergency:notify` has no realtime equivalent
  /// (matching expands the radius silently; notification-service may push).
  void _onOrderStatus(dynamic data) {
    if (!mounted || data is! Map) return;
    final orderId = data['orderId']?.toString();
    if (orderId != null && orderId != widget.booking.shipmentId) return;
    if (data['status']?.toString() == 'ASSIGNED') {
      setState(() {
        _driverAssigned = true;
      });
    }
  }

  void _onTripStatus(dynamic data) {
    if (!mounted || data is! Map) return;
    final orderId = data['orderId']?.toString();
    if (orderId != null && orderId != widget.booking.shipmentId) return;
    final status = data['status']?.toString();
    if (status == null || status == 'ASSIGNED' || status == 'CANCELLED' || status == 'FAILED') return;
    Navigator.pushReplacementNamed(
      context,
      '/active_trip',
      arguments: {
        'tripId': data['tripId']?.toString(),
        'booking': widget.booking,
      },
    );
  }

  void _setupSocketListeners() {
    final socketService = ref.read(socketServiceProvider);
    socketService.subscribeOrder(widget.booking.shipmentId);
    socketService.on(SocketEvents.orderStatus, _onOrderStatus);
    socketService.on(SocketEvents.tripStatus, _onTripStatus);
  }

  @override
  void dispose() {
    final socketService = ref.read(socketServiceProvider);
    socketService.off(SocketEvents.orderStatus, _onOrderStatus);
    socketService.off(SocketEvents.tripStatus, _onTripStatus);
    socketService.unsubscribeOrder(widget.booking.shipmentId);
    _countdownTimer?.cancel();
    super.dispose();
  }

  String _formatCountdown(Duration d) {
    if (d.isNegative) return 'Pickup time arrived';
    final days = d.inDays;
    final hours = d.inHours.remainder(24);
    final minutes = d.inMinutes.remainder(60);
    final parts = <String>[];
    if (days > 0) parts.add('${days}d');
    if (hours > 0) parts.add('${hours}h');
    parts.add('${minutes}m');
    return parts.join(' ');
  }

  String _formatPickupDateTime() {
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

  Future<void> _confirmCancel() async {
    if (_isCancelling) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Cancel Entire Shipment?'),
        content: const Text(
          'This will cancel your scheduled pickup entirely. '
          'This action cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Keep Booking'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Yes, Cancel'),
          ),
        ],
      ),
    );
    if (confirmed == true) _cancelRequest();
  }

  Future<void> _cancelRequest() async {
    setState(() => _isCancelling = true);
    try {
      final authNotifier = ref.read(authProvider.notifier);
      final accessToken = await authNotifier.getValidAccessToken();
      if (accessToken == null || accessToken.isEmpty) return;
      final repository = ref.read(shipmentRepositoryProvider);
      final result = await repository.cancelMatching(
        accessToken: accessToken,
        shipmentId: widget.booking.shipmentId,
      );
      if (!mounted) return;
      final refund = result['refund'];
      if (refund is Map<String, dynamic> &&
          refund['outcome'] == 'refund_pending') {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('cancel.refundPending'))),
        );
      }
      Navigator.popUntil(context, (route) => route.isFirst);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            NetworkErrorMapper.localize(
              e,
              tr: context.tr,
              fallbackKey: 'error.cancelFailed',
            ),
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _isCancelling = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;
    final pickupTimeFormatted = _formatPickupDateTime();
    final countdownText = _formatCountdown(_timeUntilPickup);
    final isPastPickup = _timeUntilPickup.isNegative;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  IconButton(
                    onPressed: () => Navigator.maybePop(context),
                    tooltip: MaterialLocalizations.of(
                      context,
                    ).backButtonTooltip,
                    icon: Icon(Icons.arrow_back, color: appColors.accent),
                  ),
                  Expanded(
                    child: Center(
                      child: Text(
                        'Shipment Status',
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontWeight: FontWeight.w700,
                          fontSize: 18,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 48),
                ],
              ),
              const SizedBox(height: 16),
              ShipmentStepper(currentStep: ShipmentFlowStep.scheduled),
              const SizedBox(height: 32),
              Expanded(
                child: SingleChildScrollView(
                  child: Column(
                    children: [
                      if (!_driverAssigned)
                        ..._buildMatchingPhase(
                          appColors,
                          pickupTimeFormatted,
                          countdownText,
                          isPastPickup,
                        )
                      else
                        ..._buildDriverAssignedPhase(
                          appColors,
                          pickupTimeFormatted,
                          countdownText,
                          isPastPickup,
                        ),
                      const SizedBox(height: 24),
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton.icon(
                          onPressed: _isCancelling ? null : _confirmCancel,
                          icon: _isCancelling
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Icon(Icons.cancel_outlined),
                          label: Text(
                            _isCancelling
                                ? 'Cancelling...'
                                : 'Cancel Entire Shipment',
                          ),
                          style: OutlinedButton.styleFrom(
                            foregroundColor: appColors.danger,
                            side: BorderSide(color: appColors.danger),
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                      TextButton.icon(
                        onPressed: () => Navigator.pushAndRemoveUntil(
                          context,
                          MaterialPageRoute(
                            builder: (_) => const MainScreen(initialIndex: 0),
                          ),
                          (route) => false,
                        ),
                        icon: Icon(
                          Icons.home_outlined,
                          color: appColors.accent,
                        ),
                        label: Text(
                          'Go to Home Page',
                          style: TextStyle(color: appColors.accent),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _buildMatchingPhase(
    AppSemanticColors appColors,
    String pickupTimeFormatted,
    String countdownText,
    bool isPastPickup,
  ) {
    return [
      const SizedBox(
        width: 80,
        height: 80,
        child: CircularProgressIndicator(strokeWidth: 4),
      ),
      const SizedBox(height: 24),
      Text(
        'Matching for scheduled pickup',
        style: TextStyle(
          color: appColors.primaryText,
          fontSize: 18,
          fontWeight: FontWeight.w700,
        ),
        textAlign: TextAlign.center,
      ),
      const SizedBox(height: 8),
      if (pickupTimeFormatted.isNotEmpty)
        Text(
          '\u{1F4C5} $pickupTimeFormatted',
          style: TextStyle(
            color: appColors.accent,
            fontSize: 15,
            fontWeight: FontWeight.w600,
          ),
          textAlign: TextAlign.center,
        ),
      const SizedBox(height: 16),
      if (!isPastPickup)
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
          decoration: BoxDecoration(
            color: appColors.accent.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Text(
            countdownText,
            style: TextStyle(
              color: appColors.accent,
              fontSize: 24,
              fontWeight: FontWeight.w800,
              fontFamily: 'monospace',
            ),
            textAlign: TextAlign.center,
          ),
        ),
      const SizedBox(height: 24),
      Text(
        'We\'re finding the best driver\nfor your scheduled pickup.',
        style: TextStyle(color: appColors.secondaryText, fontSize: 14),
        textAlign: TextAlign.center,
      ),
      const SizedBox(height: 8),
      Text(
        'Once a driver is booked, you\'ll see\ntheir details here with a countdown to pickup.',
        style: TextStyle(color: appColors.secondaryText, fontSize: 12),
        textAlign: TextAlign.center,
      ),
    ];
  }

  List<Widget> _buildDriverAssignedPhase(
    AppSemanticColors appColors,
    String pickupTimeFormatted,
    String countdownText,
    bool isPastPickup,
  ) {
    return [
      Container(
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(
          color: appColors.success.withValues(alpha: 0.1),
          shape: BoxShape.circle,
        ),
        child: const Icon(Icons.check_circle, size: 64, color: Colors.green),
      ),
      const SizedBox(height: 16),
      Text(
        'Driver Booked!',
        style: TextStyle(
          color: appColors.success,
          fontSize: 22,
          fontWeight: FontWeight.w800,
        ),
      ),
      const SizedBox(height: 16),
      Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: appColors.surface,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (_driverName != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  children: [
                    const Icon(Icons.person, size: 20),
                    const SizedBox(width: 8),
                    Text(
                      _driverName!,
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: appColors.primaryText,
                      ),
                    ),
                    if (_driverRating != null) ...[
                      const SizedBox(width: 8),
                      Icon(Icons.star, size: 16, color: Colors.amber),
                      Text(
                        _driverRating!.toStringAsFixed(1),
                        style: TextStyle(
                          fontSize: 14,
                          color: appColors.secondaryText,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            if (_vehicleInfo != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  children: [
                    const Icon(Icons.directions_car, size: 20),
                    const SizedBox(width: 8),
                    Text(
                      _vehicleInfo!,
                      style: TextStyle(
                        fontSize: 14,
                        color: appColors.secondaryText,
                      ),
                    ),
                  ],
                ),
              ),
            const Divider(height: 24),
            Row(
              children: [
                const Icon(Icons.route, size: 16, color: Colors.grey),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    '${widget.booking.pickup} \u2192 ${widget.booking.dropoff}',
                    style: TextStyle(
                      fontSize: 13,
                      color: appColors.primaryText,
                    ),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                const Icon(Icons.inventory_2, size: 16, color: Colors.grey),
                const SizedBox(width: 8),
                Text(
                  widget.booking.cargoType.isNotEmpty
                      ? widget.booking.cargoType
                      : 'Cargo',
                  style: TextStyle(
                    fontSize: 13,
                    color: appColors.secondaryText,
                  ),
                ),
                if (widget.booking.weight.isNotEmpty) ...[
                  const SizedBox(width: 12),
                  const Icon(
                    Icons.monitor_weight,
                    size: 14,
                    color: Colors.grey,
                  ),
                  const SizedBox(width: 4),
                  Text(
                    widget.booking.weight,
                    style: TextStyle(
                      fontSize: 13,
                      color: appColors.secondaryText,
                    ),
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
      const SizedBox(height: 24),
      if (pickupTimeFormatted.isNotEmpty)
        Text(
          'Booked for:',
          style: TextStyle(
            color: appColors.secondaryText,
            fontSize: 13,
            fontWeight: FontWeight.w500,
          ),
        ),
      if (pickupTimeFormatted.isNotEmpty)
        Text(
          '\u{1F4C5} $pickupTimeFormatted',
          style: TextStyle(
            color: appColors.primaryText,
            fontSize: 16,
            fontWeight: FontWeight.w700,
          ),
        ),
      const SizedBox(height: 12),
      if (!isPastPickup)
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
          decoration: BoxDecoration(
            color: appColors.accent.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Column(
            children: [
              Text(
                countdownText,
                style: TextStyle(
                  color: appColors.accent,
                  fontSize: 28,
                  fontWeight: FontWeight.w800,
                  fontFamily: 'monospace',
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'until pickup',
                style: TextStyle(color: appColors.secondaryText, fontSize: 12),
              ),
            ],
          ),
        ),
      const SizedBox(height: 16),
      Text(
        'Your driver has been booked.\nWe\'ll notify you 30 minutes before pickup time.',
        style: TextStyle(color: appColors.secondaryText, fontSize: 13),
        textAlign: TextAlign.center,
      ),
    ];
  }
}
