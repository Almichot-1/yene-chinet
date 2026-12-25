import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/shipment_repository.dart';

class HomeStats {
  final int activeShipments;
  final int driversOnline;
  final int pendingInvoices;

  const HomeStats({
    required this.activeShipments,
    required this.driversOnline,
    required this.pendingInvoices,
  });
}

final homeStatsProvider = FutureProvider.autoDispose<HomeStats>((ref) async {
  ref.watch(authProvider);
  final token = await ref.read(authProvider.notifier).getValidAccessToken();
  if (token == null || token.isEmpty) {
    return const HomeStats(
      activeShipments: 0,
      driversOnline: 0,
      pendingInvoices: 0,
    );
  }

  final repository = ref.watch(shipmentRepositoryProvider);

  final results = await Future.wait([
    repository.getActiveShipmentCount(accessToken: token),
    repository.getOnlineDriversCount(accessToken: token),
    repository.getPendingInvoiceCount(accessToken: token),
  ]);

  return HomeStats(
    activeShipments: results[0],
    driversOnline: results[1],
    pendingInvoices: results[2],
  );
});
