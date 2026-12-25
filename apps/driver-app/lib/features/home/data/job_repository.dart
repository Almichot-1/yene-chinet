import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../../../core/idempotency.dart';
import '../models/shipment_offer.dart';

final jobRepositoryProvider = Provider<JobRepository>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return JobRepository(apiClient);
});

/// Driver offers — Matching Service (design 5.8).
class JobRepository {
  final ApiClient _api;

  JobRepository(this._api);

  Future<List<ShipmentOffer>> _list(Map<String, dynamic> params) async {
    final response = await _api.get<dynamic>('/offers', queryParameters: params);
    return OfferListResponse.fromJson({
      'data': response.data,
      if (response.meta != null) 'meta': response.meta!.raw,
    }).offers;
  }

  /// Current active (PENDING, not expired) offers — `GET /offers/me`.
  Future<List<ShipmentOffer>> getAvailableOffers({
    int page = 1,
    int limit = 20,
  }) async {
    final response = await _api.get<dynamic>('/offers/me');
    final data = response.data;
    if (data is! List) return [];
    return data
        .whereType<Map>()
        .map((e) => ShipmentOffer.fromJson(Map<String, dynamic>.from(e)))
        .toList();
  }

  /// Offer history by status (`GET /offers?status=&page&limit`). The server
  /// accepts the old lower-case filters (pending, accepted, rejected, expired).
  Future<List<ShipmentOffer>> getOffersByStatus(
    String status, {
    int page = 1,
    int limit = 20,
  }) {
    return _list({'page': page, 'limit': limit, 'status': status});
  }

  /// Accept an offer (`POST /offers/:id/accept`, Idempotency-Key). First accept
  /// wins. The trip is created by Trip and Tracking after Order assigns the
  /// driver, so the trip id is looked up by order for a short while.
  Future<String> acceptOffer(String offerId) async {
    final response = await _api.post<Map<String, dynamic>>(
      '/offers/$offerId/accept',
      headers: idempotencyHeader(),
    );
    final offer = response.data;
    final orderId = (offer?['orderId'] ?? offer?['order']?['id'])?.toString();
    final directTripId = offer?['tripId']?.toString();
    if (directTripId != null && directTripId.isNotEmpty) return directTripId;
    if (orderId == null || orderId.isEmpty) {
      throw Exception(response.message ?? 'Offer accepted but the order is unknown');
    }
    for (var attempt = 0; attempt < 15; attempt++) {
      try {
        final trip = await _api.get<Map<String, dynamic>>('/trips/by-order/$orderId');
        final tripId = trip.data?['id']?.toString();
        if (tripId != null && tripId.isNotEmpty) return tripId;
      } catch (_) {
        // Trip not created yet (event still in flight) — retry.
      }
      await Future<void>.delayed(const Duration(seconds: 1));
    }
    throw Exception('Offer accepted. Your trip is being prepared — open Jobs in a moment.');
  }

  /// Reject an offer (`POST /offers/:id/reject {reason}`).
  Future<void> rejectOffer(String offerId, {String? reason}) async {
    await _api.post('/offers/$offerId/reject', data: {
      if (reason != null && reason.isNotEmpty) 'reason': reason,
    });
  }

  /// Get details of a single offer (`GET /offers/:id`).
  Future<ShipmentOffer?> getOfferById(String offerId) async {
    final response = await _api.get<ShipmentOffer>(
      '/offers/$offerId',
      fromJsonT: ShipmentOffer.fromJson,
    );
    return response.data;
  }
}
