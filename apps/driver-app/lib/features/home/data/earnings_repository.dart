import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../../../core/api_response.dart';
import '../../../core/idempotency.dart';
import '../models/earnings_summary.dart';

final earningsRepositoryProvider = Provider<EarningsRepository>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return EarningsRepository(apiClient);
});

/// Earnings and wallet — Payment and Wallet Service (design 5.10), `/wallet/me/*`.
///
/// The API returns integer santim (`...Santim`); the screens and models were
/// written for ETB amounts, so values are converted here (santim / 100).
class EarningsRepository {
  final ApiClient _api;

  EarningsRepository(this._api);

  static double _etb(dynamic santim) => santim is num ? santim / 100 : 0;

  Future<Map<String, dynamic>> _wallet() async {
    final response = await _api.get<Map<String, dynamic>>('/wallet/me');
    final w = response.data;
    if (w == null) throw Exception('Failed to fetch wallet');
    return w;
  }

  /// Earnings summary for the dashboard: `GET /wallet/me/summary` + wallet balances.
  Future<EarningsSummary?> getEarningsSummary() async {
    final summary = await _api.get<Map<String, dynamic>>('/wallet/me/summary');
    final s = summary.data ?? const <String, dynamic>{};
    Map<String, dynamic> w = const {};
    try {
      w = await _wallet();
    } catch (_) {}
    return EarningsSummary.fromJson({
      ...s,
      'balance': _etb(w['balanceSantim'] ?? s['balanceSantim']),
      'availableBalance': _etb(w['availableSantim'] ?? s['availableSantim']),
      'pendingWithdrawalTotal': _etb(w['pendingWithdrawalSantim'] ?? s['pendingWithdrawalSantim']),
      'todayEarnings': _etb(s['todayEarningsSantim']),
      'weekEarnings': _etb(s['weekEarningsSantim']),
      'monthEarnings': _etb(s['monthEarningsSantim']),
    });
  }

  /// Current wallet balance in ETB.
  Future<double> getBalance() async {
    final w = await _wallet();
    return _etb(w['balanceSantim']);
  }

  /// Full wallet view (balance, available balance, pending withdrawals).
  Future<WalletSummary?> getWallet() async {
    final w = await _wallet();
    return WalletSummary.fromJson({
      'id': w['walletId'],
      'userId': w['userId'],
      'balance': _etb(w['balanceSantim']),
      'availableBalance': _etb(w['availableSantim']),
      'pendingWithdrawalTotal': _etb(w['pendingWithdrawalSantim']),
      'currency': w['currency'] ?? 'ETB',
    });
  }

  Map<String, dynamic> _paging(PageMeta? meta, int page, int limit, int count) => {
        'total': meta?.total ?? count,
        'page': meta?.page ?? page,
        'limit': meta?.limit ?? limit,
        'hasMore': meta?.hasMore ?? false,
      };

  /// Paginated ledger entries (`GET /wallet/me/transactions`).
  Future<TransactionListResponse> getTransactions({
    int page = 1,
    int limit = 20,
    String? type,
  }) async {
    final response = await _api.get<dynamic>(
      '/wallet/me/transactions',
      queryParameters: {
        'page': page,
        'limit': limit,
        if (type != null) 'type': type,
      },
    );
    final raw = response.data is List ? response.data as List : const [];
    final items = raw.whereType<Map>().map((e) {
      final t = Map<String, dynamic>.from(e);
      return <String, dynamic>{
        ...t,
        'amount': _etb(t['amountSantim']),
        'tripId': t['tripId'] ?? t['orderId'],
      };
    }).toList();
    return TransactionListResponse.fromJson({
      'transactions': items,
      ..._paging(response.meta, page, limit, items.length),
    });
  }

  /// Paginated withdrawal history (`GET /wallet/me/withdrawals`).
  Future<WithdrawListResponse> getWithdrawals({
    int page = 1,
    int limit = 20,
  }) async {
    final response = await _api.get<dynamic>(
      '/wallet/me/withdrawals',
      queryParameters: {'page': page, 'limit': limit},
    );
    final raw = response.data is List ? response.data as List : const [];
    final items = raw.whereType<Map>().map((e) {
      final w = Map<String, dynamic>.from(e);
      return <String, dynamic>{...w, 'amount': _etb(w['amountSantim'])};
    }).toList();
    return WithdrawListResponse.fromJson({
      'withdrawals': items,
      ..._paging(response.meta, page, limit, items.length),
    });
  }

  /// Request a withdrawal (`POST /wallet/me/withdrawals`, Idempotency-Key).
  /// [amount] is ETB from the form; the API takes integer santim.
  Future<WithdrawResult> withdraw({
    required double amount,
    required String method,
    String? accountNumber,
    String? accountHolder,
    String? bankName,
    String? phone,
  }) async {
    final response = await _api.post<Map<String, dynamic>>(
      '/wallet/me/withdrawals',
      headers: idempotencyHeader(),
      data: {
        'amountSantim': (amount * 100).round(),
        'method': method,
        if (accountNumber != null) 'accountNumber': accountNumber,
        if (accountHolder != null) 'accountHolder': accountHolder,
        if (bankName != null) 'bankName': bankName,
        if (phone != null) 'phone': phone,
      },
    );
    final data = response.data;
    if (data == null) {
      throw Exception('Withdrawal failed: no response from server');
    }
    final withdrawal = data['withdrawal'] is Map
        ? Map<String, dynamic>.from(data['withdrawal'] as Map)
        : <String, dynamic>{};
    return WithdrawResult.fromJson({
      'withdrawal': {...withdrawal, 'amount': _etb(withdrawal['amountSantim'])},
      'availableBalance': _etb(data['availableSantim']),
      'pendingWithdrawalTotal': _etb(data['pendingWithdrawalSantim']),
    });
  }

  /// Add a payout method (`POST /wallet/me/methods`).
  Future<void> addPayoutMethod({
    required String method,
    String? accountNumber,
    String? accountHolder,
    String? bankName,
    String? phone,
    bool isDefault = false,
  }) async {
    await _api.post('/wallet/me/methods', data: {
      'method': method,
      if (accountNumber != null) 'accountNumber': accountNumber,
      if (accountHolder != null) 'accountHolder': accountHolder,
      if (bankName != null) 'bankName': bankName,
      if (phone != null) 'phone': phone,
      'isDefault': isDefault,
    });
  }
}
