/// Summary of a driver's earnings for the dashboard.
class EarningsSummary {
  final double balance;
  final double availableBalance;
  final double pendingWithdrawalTotal;
  final double todayEarnings;
  final double weekEarnings;
  final double monthEarnings;
  final int activeTrips;
  final int completedTrips;
  final int todayCompletedTrips;
  final int totalTrips;
  final int onlineRequests;
  final int scheduledTrips;

  const EarningsSummary({
    required this.balance,
    required this.availableBalance,
    required this.pendingWithdrawalTotal,
    required this.todayEarnings,
    required this.weekEarnings,
    required this.monthEarnings,
    required this.activeTrips,
    required this.completedTrips,
    required this.todayCompletedTrips,
    required this.totalTrips,
    required this.onlineRequests,
    required this.scheduledTrips,
  });

  factory EarningsSummary.fromJson(Map<String, dynamic> json) {
    return EarningsSummary(
      balance: (json['balance'] as num?)?.toDouble() ?? 0,
      availableBalance: (json['availableBalance'] as num?)?.toDouble() ?? 0,
      pendingWithdrawalTotal:
          (json['pendingWithdrawalTotal'] as num?)?.toDouble() ?? 0,
      todayEarnings: (json['todayEarnings'] as num?)?.toDouble() ?? 0,
      weekEarnings: (json['weekEarnings'] as num?)?.toDouble() ?? 0,
      monthEarnings: (json['monthEarnings'] as num?)?.toDouble() ?? 0,
      activeTrips: (json['activeTrips'] as num?)?.toInt() ?? 0,
      completedTrips: (json['completedTrips'] as num?)?.toInt() ?? 0,
      todayCompletedTrips: (json['todayCompletedTrips'] as num?)?.toInt() ?? 0,
      totalTrips: (json['totalTrips'] as num?)?.toInt() ?? 0,
      onlineRequests: (json['onlineRequests'] as num?)?.toInt() ?? 0,
      scheduledTrips: (json['scheduledTrips'] as num?)?.toInt() ?? 0,
    );
  }

  Map<String, dynamic> toJson() => {
    'balance': balance,
    'availableBalance': availableBalance,
    'pendingWithdrawalTotal': pendingWithdrawalTotal,
    'todayEarnings': todayEarnings,
    'weekEarnings': weekEarnings,
    'monthEarnings': monthEarnings,
    'activeTrips': activeTrips,
    'completedTrips': completedTrips,
    'todayCompletedTrips': todayCompletedTrips,
    'totalTrips': totalTrips,
    'onlineRequests': onlineRequests,
    'scheduledTrips': scheduledTrips,
  };

  String get balanceFormatted => _formatCurrency(balance);
  String get availableBalanceFormatted => _formatCurrency(availableBalance);
  String get pendingWithdrawalTotalFormatted =>
      _formatCurrency(pendingWithdrawalTotal);
  String get todayFormatted => _formatCurrency(todayEarnings);
  String get weekFormatted => _formatCurrency(weekEarnings);
  String get monthFormatted => _formatCurrency(monthEarnings);

  static String _formatCurrency(double amount) {
    final whole = amount.floor();
    final fraction = ((amount - whole) * 100).round();
    final parts = <String>[];
    var remaining = whole;
    while (remaining > 999) {
      parts.insert(0, '${(remaining % 1000).toString().padLeft(3, '0')}');
      remaining = remaining ~/ 1000;
    }
    parts.insert(0, remaining.toString());
    return '${parts.join(',')}.${fraction.toString().padLeft(2, '0')}';
  }
}

/// A single wallet transaction.
class Transaction {
  final String id;
  final double amount;
  final String type; // credit, debit
  final String category; // trip_earning, withdrawal, bonus, refund
  final String description;
  final String? tripId;
  final String? reference;
  final DateTime createdAt;

  const Transaction({
    required this.id,
    required this.amount,
    required this.type,
    required this.category,
    required this.description,
    this.tripId,
    this.reference,
    required this.createdAt,
  });

  factory Transaction.fromJson(Map<String, dynamic> json) {
    return Transaction(
      id: json['id']?.toString() ?? '',
      amount: (json['amount'] as num?)?.toDouble() ?? 0,
      type: json['type']?.toString() ?? 'credit',
      category: json['category']?.toString() ?? '',
      description: json['description']?.toString() ?? '',
      tripId: json['tripId']?.toString(),
      reference: json['reference']?.toString(),
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? '') ?? DateTime.now(),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'amount': amount,
    'type': type,
    'category': category,
    'description': description,
    'tripId': tripId,
    'reference': reference,
    'createdAt': createdAt.toIso8601String(),
  };

  bool get isCredit => type == 'credit';
  bool get isDebit => type == 'debit';
}

/// Paginated list of transactions.
class TransactionListResponse {
  final List<Transaction> transactions;
  final int total;
  final int page;
  final int limit;
  final bool hasMore;

  const TransactionListResponse({
    required this.transactions,
    required this.total,
    required this.page,
    required this.limit,
    required this.hasMore,
  });

  factory TransactionListResponse.fromJson(Map<String, dynamic> json) {
    final data = json['data'] as Map<String, dynamic>? ?? json;
    final items = (data['transactions'] as List<dynamic>?)
            ?.map((e) => Transaction.fromJson(e as Map<String, dynamic>))
            .toList() ??
        [];

    return TransactionListResponse(
      transactions: items,
      total: (data['total'] as num?)?.toInt() ?? items.length,
      page: (data['page'] as num?)?.toInt() ?? 1,
      limit: (data['limit'] as num?)?.toInt() ?? 20,
      hasMore: (data['hasMore'] as bool?) ?? false,
    );
  }
}

/// The driver's wallet with total, available, and pending-withdrawal amounts.
class WalletSummary {
  final String id;
  final String userId;
  final double balance;
  final double availableBalance;
  final double pendingWithdrawalTotal;
  final String currency;

  const WalletSummary({
    required this.id,
    required this.userId,
    required this.balance,
    required this.availableBalance,
    required this.pendingWithdrawalTotal,
    required this.currency,
  });

  factory WalletSummary.fromJson(Map<String, dynamic> json) {
    return WalletSummary(
      id: json['id']?.toString() ?? '',
      userId: json['userId']?.toString() ?? '',
      balance: (json['balance'] as num?)?.toDouble() ?? 0,
      availableBalance: (json['availableBalance'] as num?)?.toDouble() ?? 0,
      pendingWithdrawalTotal:
          (json['pendingWithdrawalTotal'] as num?)?.toDouble() ?? 0,
      currency: json['currency']?.toString() ?? 'ETB',
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'userId': userId,
        'balance': balance,
        'availableBalance': availableBalance,
        'pendingWithdrawalTotal': pendingWithdrawalTotal,
        'currency': currency,
      };
}

/// A driver's withdrawal request as returned by the backend.
class WithdrawalRequest {
  final String id;
  final double amount;
  final String status;
  final String? method;
  final String? bankName;
  final String? accountNumber;
  final String? accountHolder;
  final String? phone;
  final String? bankReference;
  final String? rejectionReason;
  final DateTime? processedAt;
  final DateTime? createdAt;

  const WithdrawalRequest({
    required this.id,
    required this.amount,
    required this.status,
    this.method,
    this.bankName,
    this.accountNumber,
    this.accountHolder,
    this.phone,
    this.bankReference,
    this.rejectionReason,
    this.processedAt,
    this.createdAt,
  });

  factory WithdrawalRequest.fromJson(Map<String, dynamic> json) {
    return WithdrawalRequest(
      id: json['id']?.toString() ?? '',
      amount: (json['amount'] as num?)?.toDouble() ?? 0,
      status: (json['status']?.toString() ?? 'pending').toLowerCase(),
      method: json['method']?.toString(),
      bankName: json['bankName']?.toString(),
      accountNumber: json['accountNumber']?.toString(),
      accountHolder: json['accountHolder']?.toString(),
      phone: json['phone']?.toString(),
      bankReference: json['bankReference']?.toString(),
      rejectionReason: json['rejectionReason']?.toString(),
      processedAt:
          DateTime.tryParse(json['processedAt']?.toString() ?? ''),
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? ''),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'amount': amount,
        'status': status,
        'method': method,
        'bankName': bankName,
        'accountNumber': accountNumber,
        'accountHolder': accountHolder,
        'phone': phone,
        'bankReference': bankReference,
        'rejectionReason': rejectionReason,
        'processedAt': processedAt?.toIso8601String(),
        'createdAt': createdAt?.toIso8601String(),
      };

  bool get isPending => status == 'pending';
  bool get isApproved => status == 'approved';
  bool get isRejected => status == 'rejected';
  bool get isPaid => status == 'paid';

  String get amountFormatted => EarningsSummary._formatCurrency(amount);
}

/// Paginated list of withdrawal requests.
class WithdrawListResponse {
  final List<WithdrawalRequest> withdrawals;
  final int total;
  final int page;
  final int limit;
  final bool hasMore;

  const WithdrawListResponse({
    required this.withdrawals,
    required this.total,
    required this.page,
    required this.limit,
    required this.hasMore,
  });

  factory WithdrawListResponse.fromJson(Map<String, dynamic> json) {
    final data = json['data'] as Map<String, dynamic>? ?? json;
    final items = (data['withdrawals'] as List<dynamic>?)
            ?.map(
              (e) => WithdrawalRequest.fromJson(e as Map<String, dynamic>),
            )
            .toList() ??
        [];

    return WithdrawListResponse(
      withdrawals: items,
      total: (data['total'] as num?)?.toInt() ?? items.length,
      page: (data['page'] as num?)?.toInt() ?? 1,
      limit: (data['limit'] as num?)?.toInt() ?? 20,
      hasMore: (data['hasMore'] as bool?) ?? false,
    );
  }
}

/// Result of submitting a withdrawal request.
class WithdrawResult {
  final WithdrawalRequest withdrawal;
  final double availableBalance;
  final double pendingWithdrawalTotal;

  const WithdrawResult({
    required this.withdrawal,
    required this.availableBalance,
    required this.pendingWithdrawalTotal,
  });

  factory WithdrawResult.fromJson(Map<String, dynamic> json) {
    final withdrawalData = json['withdrawal'] as Map<String, dynamic>? ?? json;
    return WithdrawResult(
      withdrawal: WithdrawalRequest.fromJson(withdrawalData),
      availableBalance: (json['availableBalance'] as num?)?.toDouble() ?? 0,
      pendingWithdrawalTotal:
          (json['pendingWithdrawalTotal'] as num?)?.toDouble() ?? 0,
    );
  }
}
