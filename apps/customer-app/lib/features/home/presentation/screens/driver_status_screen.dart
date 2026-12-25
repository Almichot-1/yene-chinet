import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../models/booking.dart';
import '../../models/shipment.dart';
import '../../../../core/socket_events.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../providers/socket_provider.dart';
import '../../../../shared/utils/date_formatter.dart';
import '../../data/shipment_repository.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../models/shipment_flow_step.dart';
import '../widgets/shipment_stepper.dart';
import 'scheduled_waiting_screen.dart';

class DriverStatusScreen extends ConsumerStatefulWidget {
  final Booking booking;
  final String? offerId;
  final String? initialStatus;

  const DriverStatusScreen({
    super.key,
    required this.booking,
    this.offerId,
    this.initialStatus,
  });

  @override
  ConsumerState<DriverStatusScreen> createState() => _DriverStatusScreenState();
}

class _DriverStatusScreenState extends ConsumerState<DriverStatusScreen> {
  Timer? _pollTimer;
  Timer? _initialDelay;
  bool _isCancelling = false;
  bool _hasResolved = false;
  bool _matchExhausted = false;
  int _pollErrorCount = 0;
  static const int _maxErrors = 3;
  DateTime? _pollStartTime;
  Duration get _pollTimeout => widget.booking.isScheduled
      ? const Duration(days: 1)
      : const Duration(minutes: 15);

  @override
  void initState() {
    super.initState();
    _pollStartTime = DateTime.now();
    _setupSocketListeners();
    ref
        .read(socketProvider.notifier)
        .joinShipmentRoom(widget.booking.shipmentId);
    final status = Shipment.normalizeStatus(widget.initialStatus ?? '');
    if (status == 'no driver found') {
      _matchExhausted = true;
      _hasResolved = true;
    } else if (status == 'driver assigned' || status == 'in transit') {
      _hasResolved = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        Navigator.pushNamedAndRemoveUntil(
          context,
          '/active_trip',
          (route) => route.settings.name == '/home',
          arguments: <String, dynamic>{'shipmentId': widget.booking.shipmentId},
        );
      });
    } else if (status == 'driver reserved') {
      _hasResolved = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        Navigator.pushReplacement(
          context,
          MaterialPageRoute(
            builder: (_) => ScheduledWaitingScreen(
              booking: widget.booking,
              initialStatus: 'driver reserved',
            ),
          ),
        );
      });
    } else {
      _startPolling();
    }
  }

  @override
  void dispose() {
    _teardownSocketListeners();
    ref
        .read(socketProvider.notifier)
        .leaveShipmentRoom(widget.booking.shipmentId);
    _initialDelay?.cancel();
    _pollTimer?.cancel();
    super.dispose();
  }

  void _startPolling() {
    _initialDelay?.cancel();
    _pollTimer?.cancel();
    final interval = widget.booking.isScheduled
        ? const Duration(seconds: 60)
        : const Duration(seconds: 5);
    _pollTimer = Timer.periodic(interval, (_) => _checkStatus());
    _initialDelay = Timer(const Duration(seconds: 3), _checkStatus);
  }

  void _stopPolling() {
    _hasResolved = true;
    _initialDelay?.cancel();
    _pollTimer?.cancel();
  }

  Future<void> _checkStatus() async {
    if (_hasResolved) return;

    if (_pollStartTime != null &&
        DateTime.now().difference(_pollStartTime!) > _pollTimeout) {
      _pollTimer?.cancel();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('driver.status.timeout'))),
      );
      return;
    }

    try {
      final authNotifier = ref.read(authProvider.notifier);
      final accessToken = await authNotifier.getValidAccessToken();
      if (!mounted) return;
      if (accessToken == null || accessToken.isEmpty) return;

      _pollErrorCount = 0;
      final repository = ref.read(shipmentRepositoryProvider);

      if (widget.offerId != null && widget.offerId!.isNotEmpty) {
        // Manual selection — poll the offer for accept/reject
        final offer = await repository.getOfferDetail(
          accessToken: accessToken,
          offerId: widget.offerId!,
        );
        if (!mounted) return;

        final status = Shipment.normalizeStatus(
          offer['status']?.toString() ?? '',
        );

        if (status == 'accepted') {
          _stopPolling();
          final shipment = await repository.getShipmentDetail(
            accessToken: accessToken,
            shipmentId: widget.booking.shipmentId,
          );
          if (!mounted) return;
          if (shipment == null) return;
          Navigator.pushNamedAndRemoveUntil(
            context,
            '/active_trip',
            (route) => route.settings.name == '/home',
            arguments: shipment,
          );
        } else if (status == 'rejected' || status == 'expired') {
          _stopPolling();
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                status == 'rejected'
                    ? context.tr('driver.status.declined')
                    : context.tr('driver.status.offerExpired'),
              ),
            ),
          );
          Navigator.pop(context);
        } else if (status == 'withdrawn') {
          _stopPolling();
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(context.tr('driver.status.offerWithdrawn'))),
          );
          Navigator.pop(context);
        }
        // candidate / sent / viewed — keep polling
      } else {
        // Auto-Assign — poll FR status
        final shipmentId = widget.booking.shipmentId;
        if (shipmentId.isEmpty) return;

        final shipment = await repository.getShipmentDetail(
          accessToken: accessToken,
          shipmentId: shipmentId,
        );
        if (!mounted) return;
        if (shipment == null) return;

        final s = Shipment.normalizeStatus(shipment.status);

        if (s == 'in transit' || s == 'driver assigned') {
          _stopPolling();
          Navigator.pushNamedAndRemoveUntil(
            context,
            '/active_trip',
            (route) => route.settings.name == '/home',
            arguments: shipment,
          );
        } else if (s == 'no driver found') {
          _stopPolling();
          if (!mounted) return;
          setState(() => _matchExhausted = true);
        } else if (s == 'delivered' || s == 'completed' || s == 'cancelled') {
          _stopPolling();
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(
                s == 'cancelled'
                    ? context.tr('driver.status.shipmentCancelled')
                    : context.tr('driver.status.shipmentCompleted'),
              ),
            ),
          );
          Navigator.pop(context);
        }
        // matching — keep polling
      }
    } catch (_) {
      _pollErrorCount++;
      if (_pollErrorCount >= _maxErrors) {
        _pollTimer?.cancel();
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('driver.status.cannotCheck'))),
        );
      }
    }
  }

  void _setupSocketListeners() {
    final socketService = ref.read(socketServiceProvider);
    socketService.on(SocketEvents.orderStatus, _onDriverAssigned);
  }

  void _teardownSocketListeners() {
    final socketService = ref.read(socketServiceProvider);
    socketService.off(SocketEvents.orderStatus, _onDriverAssigned);
  }

  /// `order.status` with status ASSIGNED replaces the old `driver:assigned`.
  void _onDriverAssigned(dynamic data) {
    if (!mounted || _hasResolved) return;
    if (data == null || data is! Map) return;
    if (data['status']?.toString() != 'ASSIGNED') return;
    final eventOrderId = data['orderId']?.toString();
    if (eventOrderId != null && eventOrderId != widget.booking.shipmentId) return;
    _stopPolling();
    final shipmentId = data['orderId']?.toString() ?? widget.booking.shipmentId;
    Navigator.pushNamedAndRemoveUntil(
      context,
      '/active_trip',
      (route) => route.settings.name == '/home',
      arguments: <String, dynamic>{'shipmentId': shipmentId},
    );
  }

  Future<void> _restartMatching() async {
    try {
      final authNotifier = ref.read(authProvider.notifier);
      final accessToken = await authNotifier.getValidAccessToken();
      if (!mounted) return;
      if (accessToken == null || accessToken.isEmpty) return;

      final repository = ref.read(shipmentRepositoryProvider);
      await repository.startMatching(
        accessToken: accessToken,
        shipmentId: widget.booking.shipmentId,
      );

      if (!mounted) return;
      setState(() {
        _matchExhausted = false;
        _pollStartTime = DateTime.now();
        _hasResolved = false;
      });
      _startPolling();
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(NetworkErrorMapper.localize(e, tr: context.tr))));
    }
  }

  Future<void> _handleCancel() async {
    if (_isCancelling) return;
    setState(() => _isCancelling = true);

    try {
      final authNotifier = ref.read(authProvider.notifier);
      final accessToken = await authNotifier.getValidAccessToken();
      if (!mounted) return;
      if (accessToken == null || accessToken.isEmpty) {
        Navigator.pop(context);
        return;
      }

      final shipmentId = widget.booking.shipmentId;
      if (shipmentId.isEmpty) {
        Navigator.pop(context);
        return;
      }

      final repository = ref.read(shipmentRepositoryProvider);
      final result = await repository.cancelMatching(
        accessToken: accessToken,
        shipmentId: shipmentId,
      );

      if (!mounted) return;
      final refund = result['refund'];
      if (refund is Map<String, dynamic> &&
          refund['outcome'] == 'refund_pending') {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('cancel.refundPending'))),
        );
      }
      Navigator.pop(context);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(NetworkErrorMapper.localize(e, tr: context.tr))));
    } finally {
      if (mounted) setState(() => _isCancelling = false);
    }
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

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
            child: PageHeader(titleKey: 'driver.status.title'),
          ),
          Expanded(
            child: SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 24,
                  vertical: 16,
                ),
                child: _matchExhausted
                    ? _buildExhaustedState(appColors)
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          const ShipmentStepper(
                            currentStep: ShipmentFlowStep.searchingDriver,
                          ),
                          const SizedBox(height: 24),
                          Center(
                            child: Container(
                              width: 100,
                              height: 100,
                              decoration: BoxDecoration(
                                color: appColors.surfaceVariant,
                                shape: BoxShape.circle,
                              ),
                              child: Icon(
                                Icons.search_rounded,
                                size: 50,
                                color: appColors.accent,
                              ),
                            ),
                          ),
                          const SizedBox(height: 24),
                          Text(
                            context.tr('driver.status.finding'),
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: appColors.primaryText,
                              fontSize: 24,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          const SizedBox(height: 12),
                          Text(
                            context
                                .tr('driver.status.notifying')
                                .replaceAll('{pickup}', widget.booking.pickup)
                                .replaceAll(
                                  '{dropoff}',
                                  widget.booking.dropoff,
                                ),
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 14,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            context.tr('driver.status.takesSeconds'),
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 12,
                            ),
                          ),
                          if (widget.booking.cargoType.trim().isNotEmpty) ...[
                            const SizedBox(height: 16),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                                vertical: 12,
                              ),
                              decoration: BoxDecoration(
                                color: appColors.surfaceVariant.withValues(
                                  alpha: 0.3,
                                ),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.inventory_2_outlined,
                                    size: 16,
                                    color: appColors.accent,
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      widget.booking.cargoType,
                                      style: TextStyle(
                                        color: appColors.primaryText,
                                        fontSize: 13,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ),
                                  if (widget.booking.total.isNotEmpty) ...[
                                    const Spacer(),
                                    Text(
                                      widget.booking.total,
                                      style: TextStyle(
                                        color: appColors.accent,
                                        fontSize: 13,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          ],
                          if (widget.booking.isScheduled) ...[
                            const SizedBox(height: 12),
                            Text(
                              '${context.tr('driver.status.scheduledPickup')}: ${_formattedPickupDate()}',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                color: appColors.secondaryText,
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                          const Spacer(),
                          SizedBox(
                            width: double.infinity,
                            child: OutlinedButton.icon(
                              onPressed: _isCancelling ? null : _handleCancel,
                              icon: _isCancelling
                                  ? const SizedBox(
                                      width: 16,
                                      height: 16,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    )
                                  : Icon(
                                      Icons.close_rounded,
                                      color: appColors.danger,
                                    ),
                              label: Text(context.tr('driver.status.cancel')),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: appColors.danger,
                                side: BorderSide(color: appColors.danger),
                                padding: const EdgeInsets.symmetric(
                                  vertical: 16,
                                ),
                                shape: RoundedRectangleBorder(
                                  borderRadius: BorderRadius.circular(16),
                                ),
                              ),
                            ),
                          ),
                          const SizedBox(height: 12),
                          TextButton.icon(
                            onPressed: () => Navigator.pushNamedAndRemoveUntil(
                              context,
                              '/home',
                              (route) => route.isFirst,
                            ),
                            icon: Icon(
                              Icons.home_outlined,
                              color: appColors.accent,
                            ),
                            label: Text(
                              context.tr('driver.status.goHome'),
                              style: TextStyle(color: appColors.accent),
                            ),
                          ),
                          const SizedBox(height: 24),
                        ],
                      ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildExhaustedState(AppSemanticColors appColors) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const ShipmentStepper(currentStep: ShipmentFlowStep.searchingDriver),
        const SizedBox(height: 24),
        Center(
          child: Container(
            width: 100,
            height: 100,
            decoration: BoxDecoration(
              color: appColors.danger.withValues(alpha: 0.1),
              shape: BoxShape.circle,
            ),
            child: Icon(
              Icons.search_off_rounded,
              size: 50,
              color: appColors.danger,
            ),
          ),
        ),
        const SizedBox(height: 24),
        Text(
          context.tr('driver.status.noDrivers'),
          textAlign: TextAlign.center,
          style: TextStyle(
            color: appColors.primaryText,
            fontSize: 24,
            fontWeight: FontWeight.w800,
          ),
        ),
        const SizedBox(height: 12),
        Text(
          context.tr('driver.status.noNearbyDrivers'),
          textAlign: TextAlign.center,
          style: TextStyle(color: appColors.secondaryText, fontSize: 14),
        ),
        const Spacer(),
        SizedBox(
          width: double.infinity,
          child: ElevatedButton.icon(
            onPressed: _restartMatching,
            icon: const Icon(Icons.refresh_rounded, size: 20),
            label: Text(context.tr('driver.status.tryAgain')),
            style: ElevatedButton.styleFrom(
              backgroundColor: appColors.primaryAction,
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 16),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            onPressed: () => Navigator.pop(context),
            icon: Icon(
              Icons.person_search_outlined,
              color: appColors.primaryAction,
              size: 20,
            ),
            label: Text(context.tr('driver.status.chooseManually')),
            style: OutlinedButton.styleFrom(
              foregroundColor: appColors.primaryAction,
              side: BorderSide(color: appColors.primaryAction),
              padding: const EdgeInsets.symmetric(vertical: 16),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
              ),
            ),
          ),
        ),
        const SizedBox(height: 12),
        TextButton.icon(
          onPressed: () => Navigator.pushNamedAndRemoveUntil(
            context,
            '/home',
            (route) => route.isFirst,
          ),
          icon: Icon(Icons.home_outlined, color: appColors.accent),
          label: Text(
            context.tr('driver.status.goHome'),
            style: TextStyle(color: appColors.accent),
          ),
        ),
        const SizedBox(height: 24),
      ],
    );
  }
}
