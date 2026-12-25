import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/safe_tr.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/shipment_card.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../data/shipment_repository.dart';
import '../../models/booking.dart';
import '../../models/shipment.dart';
import '../../providers/shipment_provider.dart';
import 'driver_status_screen.dart';
import 'scheduled_waiting_screen.dart';
import 'active_trip_screen.dart';

enum HistoryShipmentTab { completed, cancelled }

class ShipmentHistoryScreen extends ConsumerStatefulWidget {
  final HistoryShipmentTab initialTab;
  const ShipmentHistoryScreen({
    super.key,
    this.initialTab = HistoryShipmentTab.completed,
  });

  @override
  ConsumerState<ShipmentHistoryScreen> createState() =>
      _ShipmentHistoryScreenState();
}

class _ShipmentHistoryScreenState extends ConsumerState<ShipmentHistoryScreen> {
  late HistoryShipmentTab _selectedTab;

  @override
  void initState() {
    super.initState();
    _selectedTab = widget.initialTab;
  }

  List<Shipment> _filteredShipments(List<Shipment> shipments) {
    return shipments.where((shipment) {
      final s = Shipment.normalizeStatus(shipment.status);
      // Only include history statuses
      if (s != 'completed' && s != 'cancelled') {
        return false;
      }

      switch (_selectedTab) {
        case HistoryShipmentTab.completed:
          return s == 'completed';
        case HistoryShipmentTab.cancelled:
          return s == 'cancelled';
      }
    }).toList();
  }

  Map<HistoryShipmentTab, int> _computeTabCounts(List<Shipment> shipments) {
    final counts = {
      HistoryShipmentTab.completed: 0,
      HistoryShipmentTab.cancelled: 0,
    };
    for (final shipment in shipments) {
      final s = Shipment.normalizeStatus(shipment.status);

      if (s == 'completed') {
        counts[HistoryShipmentTab.completed] =
            counts[HistoryShipmentTab.completed]! + 1;
      } else if (s == 'cancelled') {
        counts[HistoryShipmentTab.cancelled] =
            counts[HistoryShipmentTab.cancelled]! + 1;
      }
    }
    return counts;
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authProvider);
    final shipmentsAsync = ref.watch(myShipmentsProvider);
    final appColors = context.appColors;

    if (!authState.isAuthenticated) {
      return Scaffold(
        backgroundColor: appColors.pageBackground,
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 32),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    width: 80,
                    height: 80,
                    decoration: BoxDecoration(
                      color: appColors.accent.withValues(alpha: 0.1),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.local_shipping_outlined,
                      color: appColors.accent,
                      size: 40,
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text(
                    context.tr('shipments.guest.title'),
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    context.tr('shipments.guest.subtitle'),
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      color: appColors.secondaryText,
                      fontSize: 14,
                    ),
                  ),
                  const SizedBox(height: 32),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      onPressed: () => Navigator.pushNamed(context, '/login'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: appColors.primaryAction,
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(18),
                        ),
                        padding: const EdgeInsets.symmetric(vertical: 18),
                      ),
                      child: Text(
                        context.tr('common.signIn'),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: OutlinedButton(
                      onPressed: () =>
                          Navigator.pushNamed(context, '/cargo_request'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: appColors.accent,
                        side: BorderSide(color: appColors.accent),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(18),
                        ),
                        padding: const EdgeInsets.symmetric(vertical: 18),
                      ),
                      child: Text(
                        context.tr('shipments.guest.requestTruck'),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: SafeArea(
        top: false,
        child: shipmentsAsync.when(
          data: (shipments) {
            final filteredShipments = _filteredShipments(shipments);
            final tabCounts = _computeTabCounts(shipments);
            return Column(
              children: [
                const BrandedHeader(
                  child: PageHeader(
                    titleKey: 'shipments.history.title',
                    showBack: false,
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 18),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const SizedBox(height: 8),
                      SizedBox(
                        height: 40,
                        child: SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          child: Row(
                            children: [
                              _TabButton(
                                label: context.tr('shipments.status.completed'),
                                count: tabCounts[HistoryShipmentTab.completed]!,
                                isSelected:
                                    _selectedTab ==
                                    HistoryShipmentTab.completed,
                                onTap: () => setState(
                                  () => _selectedTab =
                                      HistoryShipmentTab.completed,
                                ),
                                colors: appColors,
                              ),
                              const SizedBox(width: 8),
                              _TabButton(
                                label: context.tr('shipments.status.cancelled'),
                                count: tabCounts[HistoryShipmentTab.cancelled]!,
                                isSelected:
                                    _selectedTab ==
                                    HistoryShipmentTab.cancelled,
                                onTap: () => setState(
                                  () => _selectedTab =
                                      HistoryShipmentTab.cancelled,
                                ),
                                colors: appColors,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 18),
                Expanded(
                  child: filteredShipments.isEmpty
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 32),
                            child: Text(
                              _emptyMessage(context),
                              textAlign: TextAlign.center,
                              style: TextStyle(color: appColors.secondaryText),
                            ),
                          ),
                        )
                      : RefreshIndicator(
                          onRefresh: () {
                            return ref.refresh(myShipmentsProvider.future);
                          },
                          child: ListView.separated(
                            padding: const EdgeInsets.symmetric(horizontal: 18),
                            itemCount: filteredShipments.length,
                            separatorBuilder: (context, index) =>
                                const SizedBox(height: 16),
                            itemBuilder: (context, index) {
                              final shipment = filteredShipments[index];
                              return ShipmentCard(
                                shipment: shipment,
                                onDetailsTap: () =>
                                    _openShipmentDetail(context, shipment),
                              );
                            },
                          ),
                        ),
                ),
                const SizedBox(height: 12),
              ],
            );
          },
          loading: () => Center(
            child: CircularProgressIndicator(color: appColors.primaryAction),
          ),
          error: (error, stackTrace) => Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.cloud_off, size: 40, color: appColors.outline),
                const SizedBox(height: 12),
                Text(
                  context.tr('shipments.history.loadFailed'),
                  style: TextStyle(color: appColors.danger),
                ),
                const SizedBox(height: 8),
                TextButton.icon(
                  onPressed: () => ref.refresh(myShipmentsProvider),
                  icon: const Icon(Icons.refresh, size: 18),
                  label: const Text('Retry'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  String _emptyMessage(BuildContext context) {
    switch (_selectedTab) {
      case HistoryShipmentTab.completed:
        return context.tr('shipments.history.empty.completed');
      case HistoryShipmentTab.cancelled:
        return context.tr('shipments.history.empty.cancelled');
    }
  }

  Future<Shipment?> _fetchDetail(Shipment shipment) async {
    final token = await ref.read(authProvider.notifier).getValidAccessToken();
    if (token == null || token.isEmpty) {
      if (!mounted) return null;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('shipments.detail.notAuthenticated')),
        ),
      );
      return null;
    }
    try {
      final repository = ref.read(shipmentRepositoryProvider);
      return await repository.getShipmentDetail(
        accessToken: token,
        shipmentId: shipment.id,
      );
    } catch (e) {
      if (!mounted) return null;
      final msg = e.toString();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            safeTr(context, msg.startsWith('Exception: ')
                ? msg.substring('Exception: '.length)
                : null),
          ),
        ),
      );
      return null;
    }
  }

  Future<void> _openShipmentDetail(
    BuildContext context,
    Shipment shipment,
  ) async {
    final s = Shipment.normalizeStatus(shipment.status);

    if (s == 'scheduled' || s == 'driver reserved') {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => ScheduledWaitingScreen(
            booking: shipment.toBooking(),
            initialStatus: shipment.status,
          ),
        ),
      );
      return;
    }

    if (s == 'pending' || s == 'matching' || s == 'no driver found') {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => DriverStatusScreen(
            booking: Booking(
              id: shipment.id,
              shipmentId: shipment.id,
              pickup: shipment.origin,
              dropoff: shipment.destination,
              distance: '',
              estimatedTime: '',
              cargoType: shipment.cargoType ?? '',
              weight: shipment.weight ?? '',
              loadDescription: shipment.loadDescription ?? '',
              subtotal: '',
              serviceFee: '',
              taxes: '',
              total: shipment.amount,
              driverName: shipment.driverName,
            ),
            initialStatus: shipment.status,
          ),
        ),
      );
      return;
    }

    if (s == 'driver assigned' || s == 'in transit') {
      final detailed = await _fetchDetail(shipment);
      if (!context.mounted) return;
      Navigator.pushNamed(
        context,
        '/active_trip',
        arguments: detailed ?? shipment,
      );
      return;
    }

    if (s == 'delivered') {
      final detailed = await _fetchDetail(shipment);
      if (!context.mounted) return;

      final isConfirmed =
          (detailed?.customerConfirmedAt != null) ||
          (shipment.customerConfirmedAt != null);

      if (!isConfirmed) {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (context) => ActiveTripScreen(
              shipment: detailed ?? shipment,
              initialTabIndex: 3, // Proof tab
            ),
          ),
        );
      } else {
        Navigator.pushNamed(
          context,
          '/history_detail',
          arguments: detailed ?? shipment,
        );
      }
      return;
    }

    if (s == 'completed' || s == 'cancelled') {
      final detailed = await _fetchDetail(shipment);
      if (!context.mounted) return;
      Navigator.pushNamed(
        context,
        '/history_detail',
        arguments: detailed ?? shipment,
      );
      return;
    }
  }
}

class _TabButton extends StatelessWidget {
  final String label;
  final int count;
  final bool isSelected;
  final VoidCallback onTap;
  final AppSemanticColors colors;

  const _TabButton({
    required this.label,
    required this.count,
    required this.isSelected,
    required this.onTap,
    required this.colors,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        height: 40,
        padding: const EdgeInsets.symmetric(horizontal: 8),
        decoration: BoxDecoration(
          color: isSelected ? colors.primaryAction : Colors.transparent,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: isSelected ? colors.primaryAction : colors.outline,
            width: 1.5,
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Text(
              label,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: isSelected ? Colors.white : colors.secondaryText,
                fontSize: 12,
                fontWeight: FontWeight.w700,
              ),
            ),
            if (count > 0) ...[
              const SizedBox(width: 4),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                decoration: BoxDecoration(
                  color: isSelected
                      ? Colors.white.withValues(alpha: 0.25)
                      : colors.primaryAction.withValues(alpha: 0.15),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  count.toString(),
                  style: TextStyle(
                    color: isSelected ? Colors.white : colors.primaryAction,
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

