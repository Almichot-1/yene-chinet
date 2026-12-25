import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/api_client.dart';
import '../../../core/api_exceptions.dart';
import '../../../shared/utils/idempotency.dart';

/// Stable category keys accepted by the backend.
///
/// These are wire values, never display text. The server validates `reason`
/// against this exact allowlist, so sending a localized label (which is what a
/// DropdownButton naturally yields) is rejected with 422 — and would also store
/// the wrong language in the admin dashboard.
enum DisputeReason {
  payment('payment'),
  service('service'),
  damage('damage'),
  other('other');

  const DisputeReason(this.key);

  final String key;
}

abstract class DisputeRepository {
  Future<void> submitDispute({
    required String tripId,
    String? orderId,
    required DisputeReason reason,
    String? description,
  });
}

class ApiDisputeRepository implements DisputeRepository {
  final ApiClient _api;

  ApiDisputeRepository(this._api);

  @override
  Future<void> submitDispute({
    required String tripId,
    String? orderId,
    required DisputeReason reason,
    String? description,
  }) async {
    // Disputes are owned by admin-service: POST /disputes (design 5.12).
    final body = <String, dynamic>{'reason': reason.key, 'tripId': tripId};
    if (orderId != null && orderId.isNotEmpty) body['orderId'] = orderId;
    final trimmed = description?.trim();
    if (trimmed != null && trimmed.isNotEmpty) {
      body['note'] = trimmed;
    }
    final action = 'dispute:${orderId ?? tripId}:${reason.key}';

    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/disputes',
        data: body,
        headers: {'Idempotency-Key': idempotencyKeys.forAction(action)},
      );
      if (response.success) idempotencyKeys.complete(action);
      // The envelope can report success:false with a 2xx status, so the business
      // result has to be checked separately from the HTTP status.
      if (!response.success) {
        throw ApiException(
          message: response.message ?? 'Failed to file dispute',
        );
      }
    } on ApiException {
      rethrow;
    } catch (e) {
      if (kDebugMode) {
        debugPrint('DisputeRepository.submitDispute failed: $e');
      }
      rethrow;
    }
  }
}

final disputeRepositoryProvider = Provider<DisputeRepository>(
  (ref) => ApiDisputeRepository(ref.watch(apiClientProvider)),
);
