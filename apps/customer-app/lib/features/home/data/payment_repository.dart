import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../../../core/network_error_mapper.dart';
import '../../../shared/utils/idempotency.dart';

/// Payments go through order-service checkout and payment-service verify
/// (design 5.7 / 5.10, CONVENTIONS §6 step 2).
abstract class PaymentRepository {
  /// Starts payment for the quoted order amount (`POST /orders/:id/checkout`).
  /// [amount] is kept for call-site compatibility; the server charges the
  /// stored quote snapshot.
  Future<Map<String, dynamic>> initPayment({
    required String accessToken,
    required String freightRequestId,
    required double amount,
    String currency = 'ETB',
  });

  /// Returns `{ status, payment }` with status lower-cased into the old app
  /// values: success | pending | failed | refunding | refunded.
  Future<Map<String, dynamic>> verifyPayment({
    required String accessToken,
    required String txRef,
  });
}

/// Design payment status -> the status strings the payment screens switch on.
String legacyPaymentStatus(String? status) {
  switch ((status ?? '').toUpperCase()) {
    case 'SUCCEEDED':
      return 'success';
    case 'FAILED':
      return 'failed';
    case 'REFUND_PENDING':
      return 'refunding';
    case 'REFUNDED':
    case 'PARTIALLY_REFUNDED':
      return 'refunded';
    case 'PENDING':
    case '':
      return 'pending';
    default:
      return status!.toLowerCase();
  }
}

class PaymentRepositoryImpl implements PaymentRepository {
  final ApiClient _api;

  PaymentRepositoryImpl(this._api);

  @override
  Future<Map<String, dynamic>> initPayment({
    required String accessToken,
    required String freightRequestId,
    required double amount,
    String currency = 'ETB',
  }) async {
    final action = 'checkout:$freightRequestId';
    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/orders/$freightRequestId/checkout',
        headers: {'Idempotency-Key': idempotencyKeys.forAction(action)},
      );
      final data = response.data ?? <String, dynamic>{};
      // Old screens read checkoutUrl / txRef at the top level.
      final payment = data['payment'];
      if (payment is Map && data['checkoutUrl'] == null) {
        return {...data, ...Map<String, dynamic>.from(payment)};
      }
      return data;
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'initPayment');
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) {
        throw Exception(friendlyKey);
      }
      rethrow;
    }
  }

  @override
  Future<Map<String, dynamic>> verifyPayment({
    required String accessToken,
    required String txRef,
  }) async {
    try {
      final response = await _api.get<Map<String, dynamic>>(
        '/payments/verify',
        queryParameters: {'tx_ref': txRef},
      );
      final data = response.data ?? <String, dynamic>{};
      final rawStatus = data['status']?.toString() ??
          (data['payment'] is Map ? (data['payment'] as Map)['status']?.toString() : null);
      return {...data, 'status': legacyPaymentStatus(rawStatus), 'rawStatus': rawStatus};
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'verifyPayment');
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) {
        throw Exception(friendlyKey);
      }
      rethrow;
    }
  }
}

final paymentRepositoryProvider = Provider<PaymentRepository>((ref) {
  return PaymentRepositoryImpl(ref.watch(apiClientProvider));
});
