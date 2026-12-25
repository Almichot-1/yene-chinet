import 'dart:async';

import 'package:flutter/material.dart';
import '../../models/shipment.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/brand_colors.dart';
import '../../../../core/widgets/stat_card.dart';
import '../../../../shared/utils/date_formatter.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../profile/providers/profile_provider.dart';
import '../../providers/notification_provider.dart';
import '../../providers/shipment_provider.dart';
import '../../providers/stats_provider.dart';
import 'driver_matching_screen.dart';
import 'driver_status_screen.dart';
import 'scheduled_waiting_screen.dart';

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  late PageController _pageController;
  int _currentPage = 0;
  int _lastUnreadCount = 0;
  Timer? _refreshTimer;
  Timer? _scrollTimer;

  final List<Map<String, dynamic>> _carouselItems = [
    {
      'imageAsset': 'assets/images/onboarding1.webp',
      'labelKey': 'home.carousel.efficient',
    },
    {
      'imageAsset': 'assets/images/onboarding2.webp',
      'labelKey': 'home.carousel.savings',
    },
    {
      'imageAsset': 'assets/images/truck_medium.png',
      'labelKey': 'home.carousel.fast',
    },
    {
      'imageAsset': 'assets/images/onboarding3.webp',
      'labelKey': 'home.carousel.verified',
    },
    {
      'imageAsset': 'assets/images/truck_heavy.png',
      'labelKey': 'home.carousel.payment',
    },
  ];

  @override
  void initState() {
    super.initState();
    _pageController = PageController(viewportFraction: 0.85);
    // Pre-warm pricing catalog in memory so opening new shipment screen is instant
    ref.read(pricingCatalogProvider);
    // Auto-scroll carousel every 5 seconds
    _startAutoScroll();
    _startAutoRefresh();
  }

  void _startAutoRefresh() {
    _refreshTimer?.cancel();
    _refreshTimer = Timer.periodic(const Duration(seconds: 15), (_) {
      if (mounted) {
        ref.invalidate(myShipmentsProvider);
        ref.invalidate(homeStatsProvider);
      }
    });
  }

  void _startAutoScroll() {
    _scrollTimer?.cancel();
    _scrollTimer = Timer(const Duration(seconds: 5), () {
      if (mounted && _pageController.hasClients) {
        final nextPage = (_currentPage + 1) % _carouselItems.length;
        _pageController.animateToPage(
          nextPage,
          duration: const Duration(milliseconds: 800),
          curve: Curves.easeInOut,
        );
        _startAutoScroll();
      }
    });
  }

  @override
  void dispose() {
    _scrollTimer?.cancel();
    _refreshTimer?.cancel();
    _pageController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          onPressed: () => Navigator.pushNamed(context, '/settings'),
          tooltip: context.tr('settings.title'),
          icon: Icon(Icons.settings, color: appColors.accent),
        ),
        title: Text(
          context.tr('nav.home'),
          style: const TextStyle(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        centerTitle: true,
        actions: [
          Consumer(
            builder: (context, ref, _) {
              final authState = ref.watch(authProvider);
              if (authState.isAuthenticated) return const SizedBox.shrink();
              return ElevatedButton(
                onPressed: () {
                  Navigator.pushNamed(context, '/login');
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: BrandColors.orange,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                  ),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 8,
                  ),
                  minimumSize: const Size(0, 36),
                ),
                child: Text(
                  context.tr('auth.login'),
                  style: const TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              );
            },
          ),
          Stack(
            children: [
              IconButton(
                onPressed: () {
                  Navigator.pushNamed(context, '/notifications');
                },
                tooltip: context.tr('nav.notifications'),
                icon: Icon(Icons.notifications_none, color: appColors.accent),
              ),
              Consumer(
                builder: (context, ref, _) {
                  final count = ref
                      .watch(unreadCountProvider)
                      .when(
                        data: (c) {
                          _lastUnreadCount = c;
                          return c;
                        },
                        error: (_, _) => _lastUnreadCount,
                        loading: () => _lastUnreadCount,
                      );
                  if (count <= 0) return const SizedBox.shrink();
                  return Positioned(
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
                        count > 99 ? '99+' : '$count',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                        ),
                        textAlign: TextAlign.center,
                      ),
                    ),
                  );
                },
              ),
            ],
          ),
        ],
      ),
      backgroundColor: appColors.pageBackground,
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            Consumer(
              builder: (context, ref, _) {
                final myShipmentsAsync = ref.watch(myShipmentsProvider);
                return myShipmentsAsync.maybeWhen(
                  data: (shipments) {
                    final active = _prioritizedActiveShipments(shipments);
                    if (active.isEmpty) return const SizedBox.shrink();
                    final s = active.first;
                    final isAssigned =
                        Shipment.normalizeStatus(s.status) == 'driver assigned';
                    final isReserved =
                        Shipment.normalizeStatus(s.status) == 'driver reserved';
                    final isMatching =
                        Shipment.normalizeStatus(s.status) == 'matching' ||
                        Shipment.normalizeStatus(s.status) == 'no driver found';
                    final isInstant =
                        !s.isScheduled &&
                        Shipment.normalizeStatus(s.status) == 'pending';

                    late final IconData bannerIcon;
                    late final String bannerTitle;
                    late final String bannerSubtitle;
                    if (isAssigned) {
                      bannerIcon = Icons.person_pin_circle;
                      bannerTitle = context.tr('home.banner.assigned.title');
                      bannerSubtitle = context.tr(
                        'home.banner.assigned.subtitle',
                      );
                    } else if (isReserved) {
                      bannerIcon = Icons.calendar_today;
                      bannerTitle = context.tr('home.banner.scheduled.title');
                      bannerSubtitle = s.pickupSchedule != null
                          ? context
                                .tr('home.banner.scheduled.date')
                                .replaceFirst(
                                  '{}',
                                  _formatBannerDate(s.pickupSchedule!),
                                )
                          : context.tr('home.banner.scheduled.title');
                    } else if (isMatching) {
                      bannerIcon = Icons.search;
                      bannerTitle = context.tr('home.banner.finding.title');
                      bannerSubtitle = context.tr(
                        'home.banner.finding.subtitle1',
                      );
                    } else if (isInstant) {
                      bannerIcon = Icons.search;
                      bannerTitle = context.tr('home.banner.finding.title');
                      bannerSubtitle = context.tr(
                        'home.banner.finding.subtitle2',
                      );
                    } else {
                      bannerIcon = Icons.calendar_today;
                      bannerTitle = context.tr('home.banner.scheduled.title');
                      bannerSubtitle = s.pickupSchedule != null
                          ? context
                                .tr('home.banner.scheduled.date')
                                .replaceFirst(
                                  '{}',
                                  _formatBannerDate(s.pickupSchedule!),
                                )
                          : context.tr('home.banner.scheduled.title');
                    }

                    return GestureDetector(
                      onTap: () => _openShipment(context, s),
                      child: Container(
                        width: double.infinity,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 12,
                        ),
                        color: Colors.amber.shade50,
                        child: Row(
                          children: [
                            Icon(
                              bannerIcon,
                              size: 20,
                              color: Colors.amber[800],
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    bannerTitle,
                                    style: TextStyle(
                                      fontWeight: FontWeight.w700,
                                      fontSize: 13,
                                      color: Colors.amber[900],
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    bannerSubtitle,
                                    style: TextStyle(
                                      fontSize: 11,
                                      color: Colors.amber[800],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                  orElse: () => const SizedBox.shrink(),
                );
              },
            ),
            Expanded(
              child: SingleChildScrollView(
                child: Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.only(
                        top: 24,
                        bottom: 20,
                        left: 18,
                        right: 18,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Builder(
                            builder: (context) {
                              final authState = ref.watch(authProvider);
                              if (authState.isGuest) {
                                return Text(
                                  context.tr('home.guest.welcome'),
                                  style: TextStyle(
                                    color: appColors.primaryText,
                                    fontSize: 24,
                                    fontWeight: FontWeight.w800,
                                  ),
                                );
                              }
                              final profileState = ref.watch(profileProvider);
                              String displayName = context.tr('common.user');
                              profileState.when(
                                data: (user) => displayName =
                                    user?.fullName ?? context.tr('common.user'),
                                loading: () => displayName = context.tr(
                                  'common.loadingDots',
                                ),
                                error: (_, _) =>
                                    displayName = context.tr('common.user'),
                              );
                              return Text(
                                '${context.tr('home.welcome')}, $displayName',
                                style: TextStyle(
                                  color: appColors.primaryText,
                                  fontSize: 24,
                                  fontWeight: FontWeight.w800,
                                ),
                              );
                            },
                          ),
                        ],
                      ),
                    ),
                    SizedBox(
                      height: 280,
                      child: PageView.builder(
                        controller: _pageController,
                        onPageChanged: (index) {
                          setState(() => _currentPage = index);
                        },
                        itemCount: _carouselItems.length,
                        itemBuilder: (context, index) {
                          final item = _carouselItems[index];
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
                                child: Stack(
                                  fit: StackFit.expand,
                                  children: [
                                    // Bundled assets (no external image hosts).
                                    Image.asset(
                                      item['imageAsset'] as String,
                                      fit: BoxFit.cover,
                                      filterQuality: FilterQuality.high,
                                      errorBuilder: (context, error, stack) {
                                        return Container(
                                          color: appColors.surface,
                                          alignment: Alignment.center,
                                          child: Text(
                                            context.tr(
                                              item['labelKey'] as String,
                                            ),
                                            textAlign: TextAlign.center,
                                            style: TextStyle(
                                              color: appColors.primaryText,
                                              fontWeight: FontWeight.w700,
                                            ),
                                          ),
                                        );
                                      },
                                    ),
                                  ],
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
                          _carouselItems.length,
                          (index) => AnimatedContainer(
                            duration: const Duration(milliseconds: 300),
                            margin: const EdgeInsets.symmetric(horizontal: 5),
                            height: 8,
                            width: _currentPage == index ? 24 : 8,
                            decoration: BoxDecoration(
                              color: _currentPage == index
                                  ? appColors.accent
                                  : appColors.outline,
                              borderRadius: BorderRadius.circular(10),
                            ),
                          ),
                        ),
                      ),
                    ),
                    Consumer(
                      builder: (context, ref, _) {
                        final authState = ref.watch(authProvider);
                        if (authState.isGuest) {
                          return Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 18,
                              vertical: 20,
                            ),
                            child: Column(
                              children: [
                                _buildHowItWorksCard(
                                  icon: Icons.edit_note,
                                  title: context.tr('home.guest.cargoTitle'),
                                  subtitle: context.tr(
                                    'home.guest.cargoSubtitle',
                                  ),
                                ),
                                const SizedBox(height: 12),
                                _buildHowItWorksCard(
                                  icon: Icons.monetization_on_outlined,
                                  title: context.tr('home.guest.priceTitle'),
                                  subtitle: context.tr(
                                    'home.guest.priceSubtitle',
                                  ),
                                ),
                                const SizedBox(height: 12),
                                _buildHowItWorksCard(
                                  icon: Icons.local_shipping,
                                  title: context.tr('home.guest.pickupTitle'),
                                  subtitle: context.tr(
                                    'home.guest.pickupSubtitle',
                                  ),
                                ),
                              ],
                            ),
                          );
                        }
                        final statsAsync = ref.watch(homeStatsProvider);
                        return statsAsync.when(
                          data: (stats) => Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 18,
                              vertical: 20,
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.activeShipments'),
                                    '${stats.activeShipments}',
                                    Icons.local_shipping,
                                    appColors.surface,
                                    appColors.primaryAction,
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.driversOnline'),
                                    '${stats.driversOnline}',
                                    Icons.person_outline,
                                    appColors.surface,
                                    const Color(0xFF16A34A),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.pendingInvoices'),
                                    '${stats.pendingInvoices}',
                                    Icons.receipt_outlined,
                                    appColors.surface,
                                    appColors.accent,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          error: (_, _) => Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 18,
                              vertical: 20,
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.activeShipments'),
                                    '-',
                                    Icons.local_shipping,
                                    appColors.surface,
                                    appColors.primaryAction,
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.driversOnline'),
                                    '-',
                                    Icons.person_outline,
                                    appColors.surface,
                                    const Color(0xFF16A34A),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.pendingInvoices'),
                                    '-',
                                    Icons.receipt_outlined,
                                    appColors.surface,
                                    appColors.accent,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          loading: () => Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 18,
                              vertical: 20,
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.activeShipments'),
                                    '...',
                                    Icons.local_shipping,
                                    appColors.surface,
                                    appColors.primaryAction,
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.driversOnline'),
                                    '...',
                                    Icons.person_outline,
                                    appColors.surface,
                                    const Color(0xFF16A34A),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: _buildStatCard(
                                    context.tr('home.stats.pendingInvoices'),
                                    '...',
                                    Icons.receipt_outlined,
                                    appColors.surface,
                                    appColors.accent,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 18,
                        vertical: 20,
                      ),
                      child: ElevatedButton.icon(
                        onPressed: () =>
                            Navigator.pushNamed(context, '/cargo_request'),
                        icon: const Icon(Icons.add_circle_outline, size: 20),
                        label: Text(context.tr('home.requestTruck')),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: appColors.primaryAction,
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(18),
                          ),
                          padding: const EdgeInsets.symmetric(vertical: 18),
                          minimumSize: const Size.fromHeight(56),
                        ),
                      ),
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

  Widget _buildStatCard(
    String label,
    String count,
    IconData icon,
    Color backgroundColor,
    Color iconColor,
  ) {
    final appColors = context.appColors;

    return StatCard(
      label: label,
      count: count,
      icon: icon,
      backgroundColor: backgroundColor,
      iconColor: iconColor,
      colors: appColors,
    );
  }

  Widget _buildHowItWorksCard({
    required IconData icon,
    required String title,
    required String subtitle,
  }) {
    final appColors = context.appColors;
    return Container(
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(18),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.04),
            blurRadius: 12,
            offset: Offset(0, 4),
          ),
        ],
      ),
      padding: const EdgeInsets.all(18),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: appColors.accent.withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Icon(icon, color: appColors.accent, size: 24),
          ),
          const SizedBox(width: 16),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: appColors.primaryText,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  subtitle,
                  style: TextStyle(
                    fontSize: 12,
                    color: appColors.secondaryText,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  /// Active shipments ordered by priority: assigned, reserved, matching,
  /// instant-pending, then scheduled.
  List<Shipment> _prioritizedActiveShipments(List<Shipment> shipments) {
    final assignedShipments = shipments
        .where((s) => Shipment.normalizeStatus(s.status) == 'driver assigned')
        .toList();
    final reservedShipments = shipments
        .where((s) => Shipment.normalizeStatus(s.status) == 'driver reserved')
        .toList();
    final matchingShipments = shipments
        .where(
          (s) =>
              !s.isScheduled &&
              (Shipment.normalizeStatus(s.status) == 'matching' ||
                  Shipment.normalizeStatus(s.status) == 'no driver found'),
        )
        .toList();
    final waitingInstant = shipments
        .where(
          (s) =>
              !s.isScheduled && Shipment.normalizeStatus(s.status) == 'pending',
        )
        .toList();
    final waitingScheduled = shipments
        .where((s) => s.isPendingScheduled)
        .toList();
    return [
      ...assignedShipments,
      ...reservedShipments,
      ...matchingShipments,
      ...waitingInstant,
      ...waitingScheduled,
    ];
  }

  void _openShipment(BuildContext context, Shipment s) {
    final normalized = Shipment.normalizeStatus(s.status);
    final isAssigned = normalized == 'driver assigned';
    final isReserved = normalized == 'driver reserved';
    final isMatching =
        normalized == 'matching' || normalized == 'no driver found';
    final isInstant = !s.isScheduled && normalized == 'pending';
    if (isAssigned) {
      Navigator.pushNamed(context, '/active_trip', arguments: s);
    } else if (isReserved) {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => ScheduledWaitingScreen(
            booking: s.toBooking(),
            initialStatus: s.status,
          ),
        ),
      );
    } else if (isMatching) {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => DriverStatusScreen(
            booking: s.toBooking(),
            initialStatus: s.status,
          ),
        ),
      );
    } else if (isInstant) {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => DriverMatchingScreen(booking: s.toBooking()),
        ),
      );
    } else {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => ScheduledWaitingScreen(
            booking: s.toBooking(),
            initialStatus: s.status,
          ),
        ),
      );
    }
  }

  String _formatBannerDate(DateTime dt) {
    final local = dt.toLocal();
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    final hour = local.hour > 12
        ? local.hour - 12
        : (local.hour == 0 ? 12 : local.hour);
    final minute = local.minute.toString().padLeft(2, '0');
    final period = local.hour >= 12 ? 'PM' : 'AM';
    final eatTime = '$hour:$minute $period';
    final habeshaTime = formatHabeshaTime(local);
    final eth = gregorianToEthiopian(local);
    final eMonth = ethiopianMonthLabel(eth.month);
    return '${months[local.month - 1]} ${local.day} at $eatTime EAT ($habeshaTime) $eMonth ${eth.day}';
  }
}
