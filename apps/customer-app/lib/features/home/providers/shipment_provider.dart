import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/shipment_repository.dart';
import '../models/pricing.dart';
import '../models/shipment.dart';

class CachedPricingCatalog {
  final PricingCatalog catalog;
  final List<Map<String, dynamic>> vehicles;

  const CachedPricingCatalog({
    required this.catalog,
    required this.vehicles,
  });
}

final pricingCatalogProvider = FutureProvider<CachedPricingCatalog>((ref) async {
  final repository = ref.watch(shipmentRepositoryProvider);
  final rawCatalog = await repository.getPricingCatalog();
  final catalog = PricingCatalog.fromJson(rawCatalog);
  final vehicles = ((rawCatalog['vehicles'] as List?) ?? [])
      .whereType<Map>()
      .map((e) => Map<String, dynamic>.from(e))
      .toList();
  return CachedPricingCatalog(
    catalog: catalog,
    vehicles: vehicles,
  );
});

final activeShipmentsProvider = FutureProvider<List<Shipment>>((ref) async {
  ref.watch(authProvider);
  final repository = ref.watch(shipmentRepositoryProvider);
  final token = await ref.read(authProvider.notifier).getValidAccessToken();
  return repository.getActiveShipments(accessToken: token);
});

final myShipmentsProvider = FutureProvider.autoDispose<List<Shipment>>((
  ref,
) async {
  ref.watch(authProvider);
  final token = await ref.read(authProvider.notifier).getValidAccessToken();
  if (token == null || token.isEmpty) {
    return [];
  }

  final repository = ref.watch(shipmentRepositoryProvider);
  final shipments = await repository.getMyShipments(accessToken: token);

  return shipments;
});

final scheduledShipmentsProvider = FutureProvider.autoDispose<List<Shipment>>((
  ref,
) async {
  final shipments = await ref.watch(myShipmentsProvider.future);
  return shipments.where((s) =>
    s.isScheduled &&
    ['scheduled', 'driver reserved'].contains(s.status.toLowerCase())
  ).toList();
});
