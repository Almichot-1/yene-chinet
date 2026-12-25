import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/api_client.dart';
import '../../../core/api_exceptions.dart';
import '../../../core/idempotency.dart';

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
    required DisputeReason reason,
    String? description,
  });
}

/// Builds the dispute body fields (`reason` key + free-text `description`).
/// Sent to Admin and Trust `POST /disputes` together with `tripId`.
///
/// `reason` carries the stable category key and the free text goes to
/// `description`; packing both into `reason` is what the server rejects with
/// 422. Extracted as a pure function so the wire shape is unit-testable without
/// standing up the HTTP layer.
Map<String, dynamic> buildDisputeBody({
  required DisputeReason reason,
  String? description,
}) {
  final body = <String, dynamic>{'reason': reason.key};
  final trimmed = description?.trim();
  if (trimmed != null && trimmed.isNotEmpty) {
    body['description'] = trimmed;
  }
  return body;
}

class ApiDisputeRepository implements DisputeRepository {
  final ApiClient _api;

  ApiDisputeRepository(this._api);

  @override
  Future<void> submitDispute({
    required String tripId,
    required DisputeReason reason,
    String? description,
  }) async {
    // Admin and Trust (design 5.12): POST /disputes. The service resolves the
    // order from the trip and enforces the allowed states and 48 h window.
    final body = <String, dynamic>{
      'tripId': tripId,
      ...buildDisputeBody(reason: reason, description: description),
    };

    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/disputes',
        data: body,
        headers: idempotencyHeader(),
      );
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
