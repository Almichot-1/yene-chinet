import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:geolocator/geolocator.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import '../../../../core/app_routes.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/app_shadows.dart';
import '../../providers/earnings_provider.dart';
import '../../providers/driver_profile_provider.dart';
import '../../providers/job_provider.dart';
import '../../providers/online_status_provider.dart';
import '../../providers/trip_provider.dart';
import '../../providers/notification_provider.dart';
import '../../../../providers/socket_provider.dart';
import '../../../../core/socket_events.dart';
import '../../../../services/socket_service.dart';
import '../../providers/home_navigation_provider.dart';
import 'earnings_screen.dart';
import 'history_screen.dart';
import 'jobs_screen.dart';
import 'profile_screen.dart';

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  late final PageController _pageController;
  late final Timer _autoSlideTimer;
  int _currentPage = 0;
  int _lastUnreadCount = 0;
  Function()? _offDeliveryListener;
  Timer? _earningsRefreshTimer;

  @override
  void initState() {
    super.initState();
    _pageController = PageController(viewportFraction: 0.85);
    _restorePendingDeliveryTripId();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _setupPendingDeliveryListener();
    });
    ref.listenManual(unreadCountProvider, (_, next) {
      next.whenOrNull(data: (count) => _lastUnreadCount = count);
    });
    _autoSlideTimer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (!mounted || !_pageController.hasClients) return;
      // 5 items in the carousel
      final nextPage = (_currentPage + 1) % 5;
      _pageController.animateToPage(
        nextPage,
        duration: const Duration(milliseconds: 800),
        curve: Curves.easeInOut,
      );
    });
    _earningsRefreshTimer = Timer.periodic(const Duration(seconds: 30), (_) {
      if (mounted) ref.invalidate(earningsSummaryProvider);
    });
  }

  @override
  void dispose() {
    _autoSlideTimer.cancel();
    _earningsRefreshTimer?.cancel();
    _pageController.dispose();
    _offDeliveryListener?.call();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final selectedIndex = ref.watch(homeNavigationProvider);
    final unreadCountAsync = ref.watch(unreadCountProvider);
    final unreadCount = unreadCountAsync.when(
      data: (count) => count,
      error: (_, _) => _lastUnreadCount,
      loading: () => _lastUnreadCount,
    );

    return Scaffold(
      backgroundColor: colors.pageBackground,
      appBar: AppBar(
              elevation: 8,
              leading: IconButton(
                icon: Icon(Icons.settings, color: colors.accent),
                onPressed: () {
                  Navigator.pushNamed(context, '/settings');
                },
              ),
              title: selectedIndex == 0
                  ? Text(
                      context.tr('nav_home'),
                      style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                      ),
                    )
                  : Text(
                      selectedIndex == 1
                          ? context.tr('nav_jobs')
                          : selectedIndex == 2
                              ? context.tr('nav_history')
                              : selectedIndex == 3
                                  ? context.tr('nav_earnings')
                                  : context.tr('profile_title'),
                      style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
              centerTitle: true,
              actions: [
                Stack(
                  children: [
                    IconButton(
                      onPressed: () =>
                          Navigator.pushNamed(context, '/notifications'),
                      icon: Icon(
                        Icons.notifications_none_rounded,
                        color: colors.accent,
                        size: 26,
                      ),
                    ),
                    if (unreadCount > 0)
                      Positioned(
                        right: 6,
                        top: 6,
                        child: Container(
                          padding: const EdgeInsets.all(4),
                          decoration: const BoxDecoration(
                            color: Colors.red,
                            shape: BoxShape.circle,
                          ),
                          constraints: const BoxConstraints(
                            minWidth: 18,
                            minHeight: 18,
                          ),
                          child: Text(
                            unreadCount > 99 ? '99+' : '$unreadCount',
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                            ),
                            textAlign: TextAlign.center,
                          ),
                        ),
                      ),
                  ],
                ),
                Padding(
                  padding: const EdgeInsets.only(right: 16.0),
                  child: GestureDetector(
                    onTap: () async {
                      final isCurrentlyOnline = ref.read(onlineStatusProvider);
                      if (!isCurrentlyOnline) {
                        bool gpsEnabled = await Geolocator.isLocationServiceEnabled();
                        var gpsPerm = await Geolocator.checkPermission();
                        var fcmSettings = await FirebaseMessaging.instance.getNotificationSettings();
                        bool notifGranted = fcmSettings.authorizationStatus == AuthorizationStatus.authorized || 
                                            fcmSettings.authorizationStatus == AuthorizationStatus.provisional;

                        if (!gpsEnabled || 
                            gpsPerm == LocationPermission.denied || 
                            gpsPerm == LocationPermission.deniedForever ||
                            !notifGranted) {
                          if (context.mounted) _showPermissionGate(context);
                          return;
                        }
                      }

                      try {
                        await ref.read(onlineStatusProvider.notifier).toggle();
                      } catch (e) {
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                NetworkErrorMapper.displayMessage(
                                  e,
                                  translate: (key) => context.tr(key),
                                ),
                              ),
                              backgroundColor: colors.danger,
                            ),
                          );
                        }
                      }
                    },
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 300),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: ref.watch(onlineStatusProvider)
                            ? Colors.green.shade600
                            : colors.secondaryText,
                        borderRadius: BorderRadius.circular(20),
                        boxShadow: AppShadows.light,
                      ),
                      child: Text(
                        ref.watch(onlineStatusProvider) ? context.tr('home_online_status') : context.tr('home_offline_status'),
                        style: const TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w800,
                          fontSize: 12,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            if (selectedIndex == 0) _buildPendingDeliveryBanner(),
            Expanded(child: _buildBody(selectedIndex)),
          ],
        ),
      ),
      bottomNavigationBar: Container(
        decoration: BoxDecoration(boxShadow: AppShadows.medium),
        child: BottomNavigationBar(
          currentIndex: selectedIndex,
          onTap: (index) {
            ref.read(homeNavigationProvider.notifier).setIndex(index);
            if (index == 3) {
              ref.invalidate(earningsSummaryProvider);
              ref.invalidate(walletBalanceProvider);
            }
          },
          type: BottomNavigationBarType.fixed,
          backgroundColor: colors.surface,
          selectedItemColor: colors.accent,
          unselectedItemColor: colors.secondaryText,
          selectedLabelStyle: const TextStyle(
            fontWeight: FontWeight.w700,
            fontSize: 11,
          ),
          unselectedLabelStyle: const TextStyle(
            fontWeight: FontWeight.w500,
            fontSize: 11,
          ),
          items: [
            BottomNavigationBarItem(
              icon: const Icon(Icons.home_rounded),
              label: context.tr('nav_home'),
            ),
            BottomNavigationBarItem(
              icon: const Icon(Icons.local_shipping_rounded),
              label: context.tr('nav_jobs'),
            ),
            BottomNavigationBarItem(
              icon: const Icon(Icons.history_rounded),
              label: context.tr('nav_history'),
            ),
            BottomNavigationBarItem(
              icon: const Icon(Icons.account_balance_wallet_outlined),
              label: context.tr('nav_earnings'),
            ),
            BottomNavigationBarItem(
              icon: const Icon(Icons.person_outline_rounded),
              label: context.tr('nav_account'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _restorePendingDeliveryTripId() async {
    final prefs = await SharedPreferences.getInstance();
    final pendingId = prefs.getString('pending_delivery_trip_id');
    if (pendingId != null && pendingId.isNotEmpty) {
      ref.read(pendingDeliveryTripIdProvider.notifier).setPendingId(pendingId);
    }
  }

  void _setupPendingDeliveryListener() {
    _offDeliveryListener?.call();
    final socketService = ref.read(socketServiceProvider);
    // trip.status arrives on the order room of the pending trip.
    final pending = ref.read(pendingDeliveryTripIdProvider);
    if (pending != null) {
      ref.read(tripDetailProvider(pending).future).then((t) {
        final orderId = t?.shipmentId;
        if (orderId != null && orderId.isNotEmpty) {
          socketService.subscribeOrder(orderId);
        }
      }).catchError((_) {});
    }
    _offDeliveryListener = socketService.on(SocketEvents.tripStatus, (data) async {
      final pendingId = ref.read(pendingDeliveryTripIdProvider);
      if (pendingId == null) return;
      final payload = SocketService.payloadOf(data);
      if (payload == null) return;
      final tripId = payload['tripId']?.toString();
      if (tripId == null || tripId != pendingId) return;
      ref.invalidate(tripDetailProvider(pendingId));
      final trip = await ref.read(tripDetailProvider(pendingId).future);
      if (!mounted) return;
      if (trip?.customerConfirmed == true) {
        ref.read(pendingDeliveryTripIdProvider.notifier).clear();
        Navigator.pushNamed(
          context,
          AppRoutes.deliveryPendingConfirmation,
          arguments: {'tripId': pendingId},
        );
      }
    });
  }

  Widget _buildPendingDeliveryBanner() {
    final pendingId = ref.watch(pendingDeliveryTripIdProvider);
    if (pendingId == null) return const SizedBox.shrink();
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      color: Colors.amber.shade50,
      child: Row(
        children: [
          Icon(Icons.hourglass_top_rounded, size: 20, color: Colors.amber[800]),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('home_awaiting_customer_confirmation'),
                  style: TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                    color: Colors.amber[900],
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  context.tr('home_delivery_submitted_waiting_receipt'),
                  style: TextStyle(
                    fontSize: 11,
                    color: Colors.amber[800],
                  ),
                ),
              ],
            ),
          ),
          TextButton(
            onPressed: () {
              ref.read(pendingDeliveryTripIdProvider.notifier).clear();
              Navigator.pushNamed(
                context,
                AppRoutes.deliveryPendingConfirmation,
                arguments: {'tripId': pendingId},
              );
            },
            style: TextButton.styleFrom(
              foregroundColor: Colors.amber[900],
              padding: const EdgeInsets.symmetric(horizontal: 12),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            child: Text(
              context.tr('home_check_status'),
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12),
            ),
          ),
          const SizedBox(width: 4),
          IconButton(
            onPressed: () {
              ref.read(pendingDeliveryTripIdProvider.notifier).clear();
            },
            icon: Icon(Icons.close_rounded, size: 18, color: Colors.amber[900]),
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(),
            visualDensity: VisualDensity.compact,
          ),
        ],
      ),
    );
  }

  Widget _buildBody(int selectedIndex) {
    switch (selectedIndex) {
      case 0:
        return _buildDashboard();
      case 1:
        return const JobsScreen();
      case 2:
        return const HistoryScreen();
      case 3:
        return const EarningsScreen();
      case 4:
        return const ProfileScreen();
      default:
        return Center(child: Text(context.tr('common_coming_soon')));
    }
  }

  Widget _buildDashboard() {
    final colors = context.appColors;

    final List<String> carouselImages = [
      // Bundled assets (the old cards were hosted on an external image host).
      'assets/images/onboarding1.webp',
      'assets/images/onboarding2.webp',
      'assets/images/onboarding3.webp',
      'assets/images/auth_background.webp',
      'assets/images/yene_chinet_logo.png',
    ];

    return SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Consumer(builder: (context, ref, _) {
            final profileAsync = ref.watch(driverProfileProvider);
            final profile = profileAsync.asData?.value;
            if (profile == null || profile.isVerified) {
              return const SizedBox.shrink();
            }
            return _buildVerificationBanner(rejected: profile.isRejected);
          }),
          Row(
            children: [
              Expanded(
                child: Consumer(builder: (context, ref, _) {
                  final earningsAsync = ref.watch(earningsSummaryProvider);
                  final earnings = earningsAsync.asData?.value;
                  return _buildSummaryCard(
                    title: context.tr('home_current_earnings'),
                    value: earnings?.todayFormatted ?? '---',
                    unit: context.tr('common_etb'),
                    subtitle: '',
                    icon: Icons.account_balance_wallet_outlined,
                    isPositive: true,
                  );
                }),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Consumer(builder: (context, ref, _) {
                  final earningsAsync = ref.watch(earningsSummaryProvider);
                  final summary = earningsAsync.asData?.value;
                  final completed = summary?.todayCompletedTrips ?? 0;
                  return _buildSummaryCard(
                    title: context.tr('home_todays_trips'),
                    value: completed.toString(),
                    unit: context.tr('home_trips_completed'),
                    subtitle: '',
                    icon: Icons.route_outlined,
                  );
                }),
              ),
            ],
          ),
          const SizedBox(height: 24),
          SizedBox(
            height: 280,
            child: PageView.builder(
              controller: _pageController,
              onPageChanged: (index) {
                setState(() => _currentPage = index);
              },
              itemCount: carouselImages.length,
              itemBuilder: (context, index) {
                final imageUrl = carouselImages[index];
                return Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 16,
                  ),
                  child: Container(
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(28),
                      boxShadow: const [
                        BoxShadow(
                          color: Color.fromRGBO(0, 0, 0, 0.08),
                          blurRadius: 24,
                          offset: Offset(0, 8),
                        ),
                      ],
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(28),
                      child: Image.asset(
                        imageUrl,
                        fit: BoxFit.cover,
                        errorBuilder: (context, error, stackTrace) => Container(
                          color: colors.surface,
                          alignment: Alignment.center,
                          child: Icon(
                            Icons.image_not_supported_rounded,
                            color: colors.secondaryText,
                            size: 48,
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 16),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: List.generate(
                carouselImages.length,
                (index) => AnimatedContainer(
                  duration: const Duration(milliseconds: 300),
                  margin: const EdgeInsets.symmetric(horizontal: 5),
                  height: 8,
                  width: _currentPage == index ? 24 : 8,
                  decoration: BoxDecoration(
                    color: _currentPage == index
                        ? colors.accent
                        : colors.outline,
                    borderRadius: BorderRadius.circular(10),
                  ),
                ),
              ),
            ),
          ),
          Consumer(builder: (context, ref, _) {
            final earningsAsync = ref.watch(earningsSummaryProvider);
            final data = earningsAsync.asData?.value;
            final onlineRequests = ref.watch(availableJobsProvider).when(
              data: (offers) => offers.length,
              error: (_, __) => 0,
              loading: () => 0,
            );
            final activeTripsCount = ref.watch(activeTripsProvider).when(
              data: (trips) => trips.length,
              error: (_, __) => data?.activeTrips ?? 0,
              loading: () => data?.activeTrips ?? 0,
            );
            return Row(
              children: [
                Expanded(
                  child: _buildDriverStatCard(
                    label: context.tr('home_active_trips'),
                    value: '$activeTripsCount',
                    icon: Icons.local_shipping_outlined,
                    backgroundColor: colors.selectedSurface,
                    iconColor: colors.primaryAction,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: _buildDriverStatCard(
                    label: context.tr('home_online_requests'),
                    value: '$onlineRequests',
                    icon: Icons.notifications_active_outlined,
                    backgroundColor: colors.danger.withValues(alpha: 0.1),
                    iconColor: colors.danger,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: _buildDriverStatCard(
                    label: context.tr('home_scheduled_trips'),
                    value: '${data?.scheduledTrips ?? 0}',
                    icon: Icons.event_available,
                    backgroundColor: colors.accent.withValues(alpha: 0.1),
                    iconColor: colors.accent,
                  ),
                ),
              ],
            );
          }),
          const SizedBox(height: 20),
          ElevatedButton.icon(
            onPressed: () => ref.read(homeNavigationProvider.notifier).setIndex(1),
            icon: const Icon(Icons.local_shipping_rounded, size: 20),
            label: Text(context.tr('home_browse_jobs')),
            style: ElevatedButton.styleFrom(
              backgroundColor: colors.primaryAction,
              foregroundColor: Colors.white,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
              ),
              padding: const EdgeInsets.symmetric(vertical: 18),
              minimumSize: const Size.fromHeight(56),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildVerificationBanner({required bool rejected}) {
    final colors = context.appColors;
    final Color bg = rejected
        ? colors.danger.withValues(alpha: 0.08)
        : Colors.amber.shade50;
    final Color fg = rejected ? colors.danger : Colors.amber.shade900;
    final Color sub = rejected ? colors.danger : Colors.amber.shade800;

    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: fg.withValues(alpha: 0.3)),
        ),
        child: Row(
          children: [
            Icon(
              rejected ? Icons.gpp_maybe_rounded : Icons.verified_user_outlined,
              color: fg,
              size: 22,
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    rejected
                        ? context.tr('home_verification_rejected')
                        : context.tr('home_verification_pending'),
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                      color: fg,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    rejected
                        ? context.tr('home_verification_rejected_desc')
                        : context.tr('home_verification_pending_desc'),
                    style: TextStyle(fontSize: 11, color: sub),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            TextButton(
              onPressed: () async {
                await Navigator.pushNamed(context, AppRoutes.verification);
                if (mounted) ref.invalidate(driverProfileProvider);
              },
              style: TextButton.styleFrom(
                foregroundColor: fg,
                padding: const EdgeInsets.symmetric(horizontal: 12),
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: Text(
                context.tr('home_verify_now'),
                style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildDriverStatCard({
    required String label,
    required String value,
    required IconData icon,
    required Color backgroundColor,
    required Color iconColor,
  }) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(18),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.04),
            blurRadius: 12,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Icon(icon, color: iconColor, size: 28),
          const SizedBox(height: 8),
          Text(
            value,
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              color: colors.primaryAction,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            label,
            textAlign: TextAlign.center,
            maxLines: 2,
            style: TextStyle(
              fontSize: 11,
              color: colors.secondaryText,
              fontWeight: FontWeight.w600,
              height: 1.3,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSummaryCard({
    required String title,
    required String value,
    required String unit,
    required String subtitle,
    required IconData icon,
    bool isPositive = false,
  }) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
        boxShadow: AppShadows.heavy,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 20, color: colors.accent),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  title,
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: colors.secondaryText,
                    letterSpacing: 0.5,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            crossAxisAlignment: CrossAxisAlignment.baseline,
            textBaseline: TextBaseline.alphabetic,
            children: [
              Text(
                value,
                style: TextStyle(
                  fontSize: 24,
                  fontWeight: FontWeight.w900,
                  color: isPositive
                      ? colors.primaryAction
                      : colors.primaryText,
                ),
              ),
              const SizedBox(width: 4),
              Text(
                unit,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: colors.secondaryText,
                ),
              ),
            ],
          ),
          if (subtitle.isNotEmpty) ...[
            const SizedBox(height: 8),
            Row(
              children: [
                if (isPositive) ...[
                  const Icon(
                    Icons.trending_up,
                    size: 14,
                    color: Colors.green,
                  ),
                  const SizedBox(width: 4),
                ],
                Text(
                  subtitle,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: isPositive
                        ? colors.primaryAction
                        : colors.secondaryText,
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
  void _showPermissionGate(BuildContext context) {
    showModalBottomSheet(
      context: context,
      backgroundColor: context.appColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.all(24.0),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Icon(Icons.location_off_rounded, size: 48, color: Colors.orange),
            const SizedBox(height: 16),
            Text(
              context.tr('home_action_required'),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            Text(
              context.tr('home_permission_desc'),
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 14, height: 1.4),
            ),
            const SizedBox(height: 24),
            ElevatedButton(
              onPressed: () async {
                Navigator.pop(ctx);
                await FirebaseMessaging.instance.requestPermission();
                var perm = await Geolocator.checkPermission();
                if (perm == LocationPermission.denied) {
                  perm = await Geolocator.requestPermission();
                }
                if (perm == LocationPermission.deniedForever) {
                  await Geolocator.openAppSettings();
                } else if (!(await Geolocator.isLocationServiceEnabled())) {
                  await Geolocator.openLocationSettings();
                }
              },
              style: ElevatedButton.styleFrom(
                backgroundColor: context.appColors.primaryAction,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 16),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
              child: Text(context.tr('home_grant_permissions'), style: const TextStyle(fontWeight: FontWeight.bold)),
            ),
          ],
        ),
      ),
    );
  }
}
