import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/earnings_repository.dart';
import '../models/earnings_summary.dart';

/// Provider for the earnings summary (dashboard stats).
final earningsSummaryProvider = FutureProvider<EarningsSummary?>((ref) async {
  final repository = ref.watch(earningsRepositoryProvider);
  return repository.getEarningsSummary();
});

/// Provider for the current wallet balance.
final walletBalanceProvider = FutureProvider<double>((ref) async {
  final repository = ref.watch(earningsRepositoryProvider);
  return repository.getBalance();
});

/// Provider for the full wallet view (balance, available, pending total).
final walletProvider = FutureProvider<WalletSummary?>((ref) async {
  final repository = ref.watch(earningsRepositoryProvider);
  return repository.getWallet();
});

/// Provider for the driver's withdrawal history.
final withdrawalsProvider = FutureProvider<List<WithdrawalRequest>>((ref) async {
  final repository = ref.watch(earningsRepositoryProvider);
  final response = await repository.getWithdrawals(limit: 50);
  return response.withdrawals;
});

/// Provider for paginated transaction history.
final transactionsProvider =
    FutureProvider<List<Transaction>>((ref) async {
  final repository = ref.watch(earningsRepositoryProvider);
  final response = await repository.getTransactions();
  return response.transactions;
});

/// Family provider for paginated transaction pages.
final transactionsPageProvider =
    FutureProvider.family<TransactionListResponse, int>((ref, page) async {
  final repository = ref.watch(earningsRepositoryProvider);
  return repository.getTransactions(page: page);
});

/// Provider for withdrawal operations.
final withdrawProvider = Provider<WithdrawNotifier>((ref) {
  final repository = ref.watch(earningsRepositoryProvider);
  return WithdrawNotifier(repository);
});

class WithdrawNotifier {
  final EarningsRepository _repository;

  WithdrawNotifier(this._repository);

  Future<WithdrawResult> withdraw({
    required double amount,
    required String method,
    String? accountNumber,
    String? accountHolder,
    String? bankName,
    String? phone,
  }) {
    return _repository.withdraw(
      amount: amount,
      method: method,
      accountNumber: accountNumber,
      accountHolder: accountHolder,
      bankName: bankName,
      phone: phone,
    );
  }
}
