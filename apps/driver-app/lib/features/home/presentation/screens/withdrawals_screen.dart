import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../models/earnings_summary.dart';
import '../../providers/earnings_provider.dart';

class WithdrawalsScreen extends ConsumerWidget {
  const WithdrawalsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;
    final withdrawalsAsync = ref.watch(withdrawalsProvider);

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(child: PageHeader(titleKey: 'withdrawals_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: withdrawalsAsync.when(
                data: (withdrawals) {
                  if (withdrawals.isEmpty) {
                    return _buildEmptyState(context, ref);
                  }
                  return RefreshIndicator(
                    onRefresh: () async {
                      final _ = await ref.refresh(withdrawalsProvider.future);
                      ref.invalidate(earningsSummaryProvider);
                      ref.invalidate(walletProvider);
                    },
                    child: ListView.separated(
                      padding: const EdgeInsets.all(24),
                      itemCount: withdrawals.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 12),
                      itemBuilder: (context, index) =>
                          _buildWithdrawalCard(context, withdrawals[index]),
                    ),
                  );
                },
                loading: () => const Center(
                  child: CircularProgressIndicator(),
                ),
                error: (error, _) => _buildErrorState(context, ref),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildEmptyState(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;
    return RefreshIndicator(
      onRefresh: () => ref.refresh(withdrawalsProvider.future),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(24),
        children: [
          const SizedBox(height: 120),
          Icon(Icons.receipt_long_outlined, size: 64, color: colors.outline),
          const SizedBox(height: 16),
          Text(
            context.tr('withdrawals_empty'),
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w700,
              color: colors.secondaryText,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildErrorState(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(Icons.cloud_off, size: 48, color: colors.outline),
          const SizedBox(height: 12),
          Text(
            context.tr('withdrawals_load_error'),
            style: TextStyle(color: colors.secondaryText),
          ),
          const SizedBox(height: 8),
          TextButton.icon(
            onPressed: () => ref.invalidate(withdrawalsProvider),
            icon: const Icon(Icons.refresh, size: 18),
            label: Text(context.tr('common_retry')),
          ),
        ],
      ),
    );
  }

  Widget _buildWithdrawalCard(BuildContext context, WithdrawalRequest request) {
    final colors = context.appColors;
    final statusColor = _statusColor(context, request);

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: colors.outline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '${request.amountFormatted} ETB',
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w900,
                        color: colors.primaryText,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      _methodLabel(context, request),
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: colors.secondaryText,
                      ),
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 6,
                ),
                decoration: BoxDecoration(
                  color: statusColor.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: statusColor.withOpacity(0.2)),
                ),
                child: Text(
                  _statusLabel(context, request),
                  style: TextStyle(
                    color: statusColor,
                    fontWeight: FontWeight.w800,
                    fontSize: 12,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (request.createdAt != null)
            _buildDetailRow(
              context,
              icon: Icons.schedule,
              text: context
                  .tr('withdrawal_submitted_on')
                  .replaceAll('{date}', _formatDate(request.createdAt!)),
            ),
          if (request.processedAt != null)
            _buildDetailRow(
              context,
              icon: Icons.event_available,
              text: context
                  .tr('withdrawal_processed_on')
                  .replaceAll('{date}', _formatDate(request.processedAt!)),
            ),
          if (request.bankReference != null && request.bankReference!.isNotEmpty)
            _buildDetailRow(
              context,
              icon: Icons.confirmation_number_outlined,
              text: request.bankReference!,
            ),
          if (request.isRejected && request.rejectionReason != null) ...[
            const SizedBox(height: 4),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: colors.danger.withOpacity(0.08),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                context
                    .tr('withdrawal_rejection_reason')
                    .replaceAll('{reason}', request.rejectionReason!),
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: colors.danger,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildDetailRow(
    BuildContext context, {
    required IconData icon,
    required String text,
  }) {
    final colors = context.appColors;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        children: [
          Icon(icon, size: 15, color: colors.secondaryText),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: colors.secondaryText,
              ),
            ),
          ),
        ],
      ),
    );
  }

  String _statusLabel(BuildContext context, WithdrawalRequest request) {
    if (request.isPending) return context.tr('withdrawal_status_pending');
    if (request.isApproved) return context.tr('withdrawal_status_approved');
    if (request.isRejected) return context.tr('withdrawal_status_rejected');
    if (request.isPaid) return context.tr('withdrawal_status_paid');
    return request.status;
  }

  Color _statusColor(BuildContext context, WithdrawalRequest request) {
    final colors = context.appColors;
    if (request.isPaid) return Colors.green;
    if (request.isApproved) return Colors.blue;
    if (request.isRejected) return colors.danger;
    return Colors.orange;
  }

  String _methodLabel(BuildContext context, WithdrawalRequest request) {
    if (request.method == 'bank_transfer') {
      return context.tr('withdraw_bank_transfer');
    }
    if (request.method == 'mobile_money') {
      return context.tr('withdraw_mobile_money');
    }
    return request.method ?? '—';
  }

  String _formatDate(DateTime dt) =>
      '${dt.day}/${dt.month}/${dt.year} ${dt.hour.toString().padLeft(2, '0')}:${dt.minute.toString().padLeft(2, '0')}';
}