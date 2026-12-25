import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../../core/app_routes.dart';
import '../../../../core/config.dart';
import '../../../../core/connectivity/connectivity_provider.dart';
import '../../../../core/connectivity/connectivity_utils.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../providers/trip_provider.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../../core/localization/app_localizations.dart';
import 'pdf_viewer_screen.dart';

class DeliveryPendingConfirmationScreen extends ConsumerStatefulWidget {
  final String? tripId;

  const DeliveryPendingConfirmationScreen({super.key, this.tripId});

  @override
  ConsumerState<DeliveryPendingConfirmationScreen> createState() =>
      _DeliveryPendingConfirmationScreenState();
}

class _DeliveryPendingConfirmationScreenState
    extends ConsumerState<DeliveryPendingConfirmationScreen>
    with SingleTickerProviderStateMixin {
  Timer? _pollTimer;
  bool _isConfirmed = false;
  String? _tripId;
  late AnimationController _animController;
  late Animation<double> _fadeAnim;
  late Animation<double> _scaleAnim;

  @override
  void initState() {
    super.initState();
    _animController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 500),
    );
    _fadeAnim = CurvedAnimation(
      parent: _animController,
      curve: Curves.easeOut,
    );
    _scaleAnim = Tween<double>(begin: 0.7, end: 1.0).animate(
      CurvedAnimation(parent: _animController, curve: Curves.elasticOut),
    );
    _resolveTripId();
  }

  void _resolveTripId() {
    if (widget.tripId != null) {
      _tripId = widget.tripId;
      ref.read(activeTripProvider.notifier).loadTrip(_tripId!);
      _startPolling();
    } else {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        final args = ModalRoute.of(context)?.settings.arguments
            as Map<String, dynamic>?;
        final resolvedTripId = args?['tripId'] as String?;
        if (resolvedTripId != null) {
          _tripId = resolvedTripId;
          ref.read(activeTripProvider.notifier).loadTrip(_tripId!);
          _startPolling();
        }
      });
    }
  }

  void _startPolling() {
    _pollTimer?.cancel();
    _pollTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      if (_tripId != null && isOnlineSync(ref)) {
        ref.invalidate(tripDetailProvider(_tripId!));
      }
    });
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _animController.dispose();
    super.dispose();
  }

  void _goToHome() async {
    if (_tripId != null) {
      await _savePendingTripId(_tripId!);
      ref.read(pendingDeliveryTripIdProvider.notifier).setPendingId(_tripId);
    }
    if (!context.mounted) return;
    Navigator.pushNamed(context, AppRoutes.home);
  }

  Future<void> _savePendingTripId(String tripId) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('pending_delivery_trip_id', tripId);
  }

  Future<void> _clearPendingTripId() async {
    ref.read(pendingDeliveryTripIdProvider.notifier).clear();
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove('pending_delivery_trip_id');
  }

  Widget _buildReceiptCard(BuildContext context, String url) {
    final colors = context.appColors;
    return GestureDetector(
      onTap: () => _openContract(context, url),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: colors.outline.withAlpha(76)),
        ),
        child: Row(
          children: [
            Icon(Icons.receipt_long_rounded, size: 24, color: Colors.green[700]),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.tr('delivery_pending_see_receipt'),
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: colors.primaryText,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    context.tr('delivery_pending_tap_receipt'),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w500,
                      color: colors.secondaryText,
                    ),
                  ),
                ],
              ),
            ),
            Icon(Icons.open_in_new_rounded, size: 18, color: colors.secondaryText),
          ],
        ),
      ),
    );
  }

  Future<void> _openContract(BuildContext context, String url) async {
    final resolved = resolveDocUrl(url);
    var uri = Uri.parse(resolved);
    if (uri.scheme != 'https' && uri.scheme != 'http') {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('history_invalid_contract_url'))),
      );
      return;
    }
    String finalUrl = resolved;
    try {
      if (uri.pathSegments.isNotEmpty && uri.pathSegments.first == 'contracts') {
        final token = await ref.read(authProvider.notifier).getValidAccessToken();
        if (token != null && token.isNotEmpty) {
          uri = uri.replace(
            queryParameters: {
              ...uri.queryParameters,
              'token': token,
            },
          );
          finalUrl = uri.toString();
        }
      }
      if (!context.mounted) return;
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => PdfViewerScreen(
            url: finalUrl,
            title: context.tr('history_detail_view_contract'),
          ),
        ),
      );
    } catch (_) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('delivery_pending_could_not_open_receipt'))),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(connectivityProvider, (prev, next) {
      final wasOnline = prev?.value ?? true;
      final isOnline = next.value ?? true;
      if (_tripId != null && !wasOnline && isOnline) {
        _startPolling();
        ref.invalidate(tripDetailProvider(_tripId!));
      }
    });

    final colors = context.appColors;
    final tripAsync = ref.watch(tripDetailProvider(_tripId ?? ''));
    final trip = tripAsync.asData?.value;
    final customerConfirmed = trip?.customerConfirmed ?? false;

    if (customerConfirmed && !_isConfirmed) {
      _isConfirmed = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          _animController.reset();
          _animController.forward();
        }
      });
    }

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
              child: PageHeader(titleKey: 'delivery_pending_status_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: tripAsync is AsyncLoading
                  ? const Center(child: CircularProgressIndicator())
                  : tripAsync is AsyncError
                      ? Center(
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(context.tr('delivery_pending_failed_load')),
                              const SizedBox(height: 16),
                              ElevatedButton(
                                onPressed: () {
                                  if (_tripId != null) {
                                    ref.invalidate(tripDetailProvider(_tripId!));
                                  }
                                },
                                child: Text(context.tr('common_retry')),
                              ),
                            ],
                          ),
                        )
                      : Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 24.0, vertical: 16),
                    child: Column(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
            Container(
              padding:
                  const EdgeInsets.symmetric(horizontal: 14, vertical: 7),
                decoration: BoxDecoration(
                  color: customerConfirmed
                      ? Colors.green[50]
                      : Colors.amber[50],
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(
                    color: customerConfirmed
                        ? Colors.green.shade300
                        : Colors.amber.shade300,
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      customerConfirmed
                          ? Icons.check_circle_rounded
                          : Icons.hourglass_top_rounded,
                      size: 15,
                      color: customerConfirmed
                          ? Colors.green[800]
                          : Colors.amber[800],
                    ),
                    const SizedBox(width: 6),
                    Text(
                      customerConfirmed
                          ? context.tr('delivery_pending_receiver_confirmed')
                          : context.tr('delivery_pending_awaiting_receiver'),
                      style: TextStyle(
                        color: customerConfirmed
                            ? Colors.green[800]
                            : Colors.amber[800],
                        fontWeight: FontWeight.w800,
                        fontSize: 11,
                        letterSpacing: 0.5,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 32),
              Container(
                width: 100,
                height: 100,
                decoration: BoxDecoration(
                  color: colors.selectedSurface,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  customerConfirmed
                      ? Icons.check_circle_rounded
                      : Icons.local_shipping_rounded,
                  size: 52,
                  color: customerConfirmed
                      ? Colors.green
                      : colors.primaryAction,
                ),
              ),
              const SizedBox(height: 24),
              Text(
                customerConfirmed ? context.tr('delivery_pending_confirmed_exclamation') : context.tr('delivery_pending_pending_confirmation'),
                style: TextStyle(
                  fontSize: 26,
                  fontWeight: FontWeight.w900,
                  color: colors.primaryText,
                ),
              ),
              const SizedBox(height: 10),
              Text(
                customerConfirmed
                    ? context.tr('delivery_pending_confirmed_desc')
                    : context.tr('delivery_pending_pending_desc'),
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 14,
                  color: colors.secondaryText,
                  height: 1.55,
                ),
              ),
              const SizedBox(height: 40),
              if (customerConfirmed)
                FadeTransition(
                  opacity: _fadeAnim,
                  child: ScaleTransition(
                    scale: _scaleAnim,
                    child: Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(
                          horizontal: 20, vertical: 18),
                      decoration: BoxDecoration(
                        color: Colors.green[50],
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                          color: Colors.green.shade300,
                          width: 1.5,
                        ),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            Icons.check_circle_rounded,
                            color: Colors.green[700],
                            size: 28,
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Text(
                              context.tr('delivery_pending_payment_released').replaceAll('{price}', (trip?.estimatedPrice ?? 0).toString()),
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: Colors.green[800],
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              if (customerConfirmed)
                const SizedBox(height: 20),
              if (customerConfirmed && trip?.contractUrl != null)
                _buildReceiptCard(context, trip!.contractUrl!),
              if (customerConfirmed)
                const SizedBox(height: 32),
              if (!customerConfirmed) ...[
                const SizedBox(height: 24),
                TextButton.icon(
                  onPressed: () => _goToHome(),
                  icon: Icon(Icons.home_rounded,
                      size: 18, color: colors.primaryAction),
                  label: Text(
                    context.tr('delivery_pending_go_home'),
                    style: TextStyle(
                      color: colors.primaryAction,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
              if (customerConfirmed)
                TextButton.icon(
                  onPressed: () async {
                    await _clearPendingTripId();
                    if (!context.mounted) return;
                    Navigator.pushNamedAndRemoveUntil(
                      context,
                      AppRoutes.home,
                      (route) => false,
                    );
                  },
                  icon: Icon(Icons.home_rounded,
                      size: 18, color: colors.primaryAction),
                  label: Text(
                    context.tr('delivery_pending_return_home'),
                    style: TextStyle(
                      color: colors.primaryAction,
                      fontWeight: FontWeight.w700,
                    ),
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
}
