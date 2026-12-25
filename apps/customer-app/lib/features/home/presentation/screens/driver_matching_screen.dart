import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/skeleton_list.dart';
import '../../models/booking.dart';
import '../../data/shipment_repository.dart';
import '../../models/shipment.dart';
import '../../../auth/providers/auth_provider.dart';
import 'driver_status_screen.dart';
import '../../models/shipment_flow_step.dart';
import '../widgets/shipment_stepper.dart';

class DriverMatchingScreen extends ConsumerStatefulWidget {
  final Booking booking;

  const DriverMatchingScreen({super.key, required this.booking});

  @override
  ConsumerState<DriverMatchingScreen> createState() =>
      _DriverMatchingScreenState();
}

class _DriverMatchingScreenState extends ConsumerState<DriverMatchingScreen> {
  List<_DriverInfo> _drivers = [];
  bool _isLoading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadEligibleDrivers();
  }

  Future<void> _loadEligibleDrivers() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    try {
      final authNotifier = ref.read(authProvider.notifier);
      final accessToken = await authNotifier.getValidAccessToken();
      if (!mounted) return;
      if (accessToken == null || accessToken.isEmpty) {
        setState(() => _error = context.tr('error.notAuthenticated'));
        return;
      }

      final shipmentId = widget.booking.shipmentId;
      if (!mounted) return;
      if (shipmentId.isEmpty) {
        setState(() => _error = context.tr('shipment.idNotFound'));
        return;
      }

      final repository = ref.read(shipmentRepositoryProvider);
      final drivers = await repository.eligibleDrivers(
        accessToken: accessToken,
        shipmentId: shipmentId,
      );
      if (!mounted) return;

      final colors = [
        const Color(0xFF4A7A7D),
        const Color(0xFF2F5E61),
        const Color(0xFF1B3F44),
        const Color(0xFF5C8A8E),
      ];

      setState(() {
        _drivers = drivers.asMap().entries.map((entry) {
          final d = entry.value;
          final distanceKm = (d['distanceKm'] as num?)?.toDouble() ?? 0;
          final ratingAvg = (d['ratingAvg'] as num?)?.toDouble() ?? 0;
          final completedTrips = (d['completedTrips'] as num?)?.toInt() ?? 0;
          final etaMin = (d['etaMinutes'] as num?)?.toInt() ?? 0;
          return _DriverInfo(
            driverUserId: d['driverUserId']?.toString() ?? '',
            name: d['fullName']?.toString() ?? 'Unknown',
            rating: ratingAvg,
            truckType: d['vehicleType']?.toString() ?? 'Truck',
            distance: '${distanceKm.toStringAsFixed(1)} km',
            arrival: etaMin > 0 ? '$etaMin min' : '-- min',
            isBestMatch: entry.key == 0,
            avatarColor: colors[entry.key % colors.length],
            completedTrips: completedTrips,
          );
        }).toList();
      });
    } catch (e) {
      if (!mounted) return;
      NetworkErrorMapper.debugLog(e, 'loadEligibleDrivers');
      setState(
        () => _error = NetworkErrorMapper.localize(
          e,
          tr: (k) => context.tr(k),
        ),
      );
    } finally {
      if (mounted) setState(() => _isLoading = false);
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
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const BrandedHeader(
              child: PageHeader(titleKey: 'driver.matching.title'),
            ),
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 8),
              child: ShipmentStepper(
                currentStep: ShipmentFlowStep.searchingDriver,
              ),
            ),
            Expanded(
              child: _isLoading
                  ? const SkeletonList(itemCount: 4)
                  : _error != null
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            _error!,
                            style: const TextStyle(color: Colors.red),
                          ),
                          const SizedBox(height: 12),
                          ElevatedButton(
                            onPressed: _isLoading ? null : _loadEligibleDrivers,
                            child: Text(context.tr('general.retry')),
                          ),
                        ],
                      ),
                    )
                  : _drivers.isEmpty
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.local_shipping_outlined,
                            size: 56,
                            color: appColors.secondaryText,
                          ),
                          const SizedBox(height: 16),
                          Text(
                            context.tr('matching.noDrivers'),
                            style: TextStyle(
                              color: appColors.primaryText,
                              fontSize: 16,
                            ),
                          ),
                          const SizedBox(height: 16),
                          ElevatedButton(
                            onPressed: _isLoading ? null : _loadEligibleDrivers,
                            child: Text(context.tr('general.retry')),
                          ),
                        ],
                      ),
                    )
                  : RefreshIndicator(
                      onRefresh: _loadEligibleDrivers,
                      child: SingleChildScrollView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                                vertical: 24,
                              ),
                              decoration: BoxDecoration(
                                color: appColors.surfaceVariant,
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    context.tr(
                                      'driver.matching.availableDrivers',
                                    ),
                                    style: TextStyle(
                                      color: appColors.primaryText,
                                      fontSize: 24,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(height: 8),
                                  Text(
                                    '${_drivers.length} ${context.tr('driver.matching.foundTrucks')}',
                                    style: TextStyle(
                                      color: appColors.secondaryText,
                                      fontSize: 14,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(height: 16),
                            Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                              ),
                              child: Column(
                                children: _drivers.map((driver) {
                                  return Padding(
                                    padding: const EdgeInsets.only(bottom: 16),
                                    child: _DriverCard(
                                      driver: driver,
                                      booking: widget.booking,
                                    ),
                                  );
                                }).toList(),
                              ),
                            ),
                            const SizedBox(height: 16),
                          ],
                        ),
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DriverCard extends ConsumerStatefulWidget {
  final _DriverInfo driver;
  final Booking booking;

  const _DriverCard({required this.driver, required this.booking});

  @override
  ConsumerState<_DriverCard> createState() => _DriverCardState();
}

class _DriverCardState extends ConsumerState<_DriverCard> {
  bool _isSelecting = false;

  Future<void> _handleSelectDriver() async {
    if (_isSelecting) return;
    setState(() => _isSelecting = true);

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
      if (!mounted) return;
      final result = await repository.selectDriver(
        accessToken: accessToken,
        shipmentId: shipmentId,
        driverUserId: widget.driver.driverUserId,
      );
      if (!mounted) return;
      final offerId = result['offerId']?.toString() ?? '';

      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => DriverStatusScreen(
            booking: widget.booking.copyWith(
              driverName: widget.driver.name,
              driverType: widget.driver.truckType,
            ),
            offerId: offerId,
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      NetworkErrorMapper.debugLog(e, 'selectDriver');
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(NetworkErrorMapper.localize(e, tr: context.tr))));
    } finally {
      if (mounted) setState(() => _isSelecting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;
    final driver = widget.driver;

    return Container(
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(24),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.04),
            blurRadius: 18,
            offset: Offset(0, 8),
          ),
        ],
      ),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
            child: Row(
              children: [
                CircleAvatar(
                  radius: 28,
                  backgroundColor: driver.avatarColor,
                  child: Text(
                    driver.initials,
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        driver.name,
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: appColors.surfaceVariant,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Row(
                              children: [
                                Icon(
                                  Icons.star,
                                  size: 14,
                                  color: appColors.accent,
                                ),
                                const SizedBox(width: 4),
                                Text(
                                  driver.rating.toStringAsFixed(1),
                                  style: TextStyle(
                                    color: appColors.primaryText,
                                    fontSize: 12,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          if (driver.completedTrips > 0)
                            Text(
                              context
                                  .tr('driver.trips')
                                  .replaceAll(
                                    '{count}',
                                    '${driver.completedTrips}',
                                  ),
                              style: TextStyle(
                                color: appColors.secondaryText,
                                fontSize: 12,
                              ),
                            ),
                          const SizedBox(width: 8),
                          Text(
                            '• ${localizedTruckTypeLabel(context, driver.truckType)}',
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                if (driver.isBestMatch)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 6,
                    ),
                    decoration: BoxDecoration(
                      color: appColors.surfaceVariant,
                      borderRadius: BorderRadius.circular(14),
                    ),
                    child: Text(
                      context.tr('driver.matching.bestMatch'),
                      style: TextStyle(
                        color: appColors.accent,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          Container(
            decoration: BoxDecoration(
              color: appColors.surfaceVariant,
              borderRadius: const BorderRadius.vertical(
                bottom: Radius.circular(24),
              ),
            ),
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
            child: Column(
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            context
                                .tr('driver.matching.distance')
                                .toUpperCase(),
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 1.2,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Icon(
                                Icons.location_on,
                                size: 14,
                                color: appColors.accent,
                              ),
                              const SizedBox(width: 6),
                              Text(
                                driver.distance,
                                style: TextStyle(
                                  color: appColors.primaryText,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            context
                                .tr('driver.matching.estArrival')
                                .toUpperCase(),
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 10,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 1.2,
                            ),
                          ),
                          const SizedBox(height: 8),
                          Row(
                            children: [
                              Icon(
                                Icons.access_time,
                                size: 14,
                                color: appColors.accent,
                              ),
                              const SizedBox(width: 6),
                              Text(
                                driver.arrival,
                                style: TextStyle(
                                  color: appColors.primaryText,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    onPressed: _isSelecting ? null : _handleSelectDriver,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: appColors.primaryAction,
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(16),
                      ),
                      elevation: 0,
                    ),
                    child: _isSelecting
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : Text(
                            context.tr('driver.matching.selectDriver'),
                            style: const TextStyle(
                              color: Colors.white,
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _DriverInfo {
  final String driverUserId;
  final String name;
  final double rating;
  final String truckType;
  final String distance;
  final String arrival;
  final bool isBestMatch;
  final Color avatarColor;
  final int completedTrips;

  const _DriverInfo({
    required this.driverUserId,
    required this.name,
    required this.rating,
    required this.truckType,
    required this.distance,
    required this.arrival,
    required this.isBestMatch,
    required this.avatarColor,
    this.completedTrips = 0,
  });

  String get initials {
    final parts = name.split(' ');
    return parts.map((p) => p.isNotEmpty ? p[0] : '').take(2).join();
  }
}
