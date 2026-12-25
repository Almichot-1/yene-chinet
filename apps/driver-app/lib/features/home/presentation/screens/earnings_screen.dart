import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/app_routes.dart';
import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../providers/earnings_provider.dart';

class EarningsScreen extends ConsumerStatefulWidget {
  const EarningsScreen({super.key});

  @override
  ConsumerState<EarningsScreen> createState() => _EarningsScreenState();
}

class _EarningsScreenState extends ConsumerState<EarningsScreen> {
  String _activeTab = 'Daily';

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final summaryAsync = ref.watch(earningsSummaryProvider);
    final transactionsAsync = ref.watch(transactionsProvider);

    return summaryAsync.when(
      data: (summary) {
        final availableBalance = summary?.availableBalanceFormatted ?? '0.00';

        return RefreshIndicator(
          onRefresh: () async {
            await Future.wait([
              ref.refresh(earningsSummaryProvider.future),
              ref.refresh(transactionsProvider.future),
              ref.refresh(walletProvider.future),
            ], eagerError: false);
          },
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('earnings_title'),
                  style: TextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w900,
                    color: colors.primaryText,
                  ),
                ),
                const SizedBox(height: 24),

                // Wallet Balance Card
                Container(
                  padding: const EdgeInsets.all(24),
                  decoration: BoxDecoration(
                    color: colors.surface,
                    borderRadius: BorderRadius.circular(24),
                    boxShadow: AppShadows.heavy,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        context.tr('earnings_available_balance'),
                        style: TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          color: colors.secondaryText,
                          letterSpacing: 0.5,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.baseline,
                        textBaseline: TextBaseline.alphabetic,
                        children: [
                          Text(
                            availableBalance,
                            style: TextStyle(
                              fontSize: 36,
                              fontWeight: FontWeight.w900,
                              color: colors.primaryAction,
                            ),
                          ),
                          const SizedBox(width: 8),
                          Text(
                            'ETB',
                            style: TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w700,
                              color: colors.secondaryText,
                            ),
                          ),
                        ],
                      ),
                      if ((summary?.pendingWithdrawalTotal ?? 0) > 0) ...[
                        const SizedBox(height: 8),
                        Text(
                          context
                              .tr('earnings_pending_approval')
                              .replaceAll(
                                '{amount}',
                                summary?.pendingWithdrawalTotalFormatted ??
                                    '0.00',
                              ),
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: colors.secondaryText,
                          ),
                        ),
                      ],
                      const SizedBox(height: 24),
                      ElevatedButton.icon(
                        onPressed: () async {
                          final submitted =
                              await Navigator.pushNamed(
                                context,
                                AppRoutes.withdraw,
                                arguments: {
                                  'availableBalance':
                                      summary?.availableBalance ?? 0.0,
                                  'pendingWithdrawalTotal':
                                      summary?.pendingWithdrawalTotal ?? 0.0,
                                },
                              )
                              as bool?;
                          if (submitted == true) {
                            ref.invalidate(earningsSummaryProvider);
                            ref.invalidate(transactionsProvider);
                            ref.invalidate(walletProvider);
                            ref.invalidate(withdrawalsProvider);
                          }
                        },
                        icon: const Icon(
                          Icons.account_balance_rounded,
                          size: 18,
                        ),
                        label: Text(
                          context.tr('earnings_withdraw_btn'),
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 14,
                          ),
                        ),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: colors.primaryAction,
                          foregroundColor: Colors.white,
                          minimumSize: const Size(double.infinity, 56),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(16),
                          ),
                          elevation: 0,
                        ),
                      ),
                      const SizedBox(height: 12),
                      OutlinedButton.icon(
                        onPressed: () async {
                          await Navigator.pushNamed(
                            context,
                            AppRoutes.withdrawals,
                          );
                          if (!context.mounted) return;
                          ref.invalidate(withdrawalsProvider);
                          ref.invalidate(earningsSummaryProvider);
                          ref.invalidate(walletProvider);
                        },
                        icon: const Icon(Icons.receipt_long_outlined, size: 18),
                        label: Text(
                          context.tr('earnings_my_withdrawals'),
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 14,
                          ),
                        ),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: colors.primaryAction,
                          side: BorderSide(color: colors.primaryAction),
                          minimumSize: const Size(double.infinity, 56),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(16),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),

                const SizedBox(height: 32),

                // Daily/Weekly Toggle
                Container(
                  padding: const EdgeInsets.all(4),
                  decoration: BoxDecoration(
                    color: colors.surfaceVariant,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Row(
                    children: [
                      _buildToggleButton(context.tr('earnings_daily'), 'Daily'),
                      _buildToggleButton(context.tr('earnings_weekly'), 'Weekly'),
                    ],
                  ),
                ),

                const SizedBox(height: 24),

                // Stats Row
                Row(
                  children: [
                    Expanded(
                      child: _buildStatCard(
                        icon: Icons.local_shipping_rounded,
                        label: _activeTab == 'Daily'
                            ? context.tr('earnings_today_earnings')
                            : context.tr('earnings_this_week_earnings'),
                        value: _activeTab == 'Daily'
                            ? '${summary?.todayFormatted ?? '0.00'} ETB'
                            : '${summary?.weekFormatted ?? '0.00'} ETB',
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: _buildStatCard(
                        icon: Icons.assignment_turned_in_outlined,
                        label: context.tr('earnings_completed_trips'),
                        value: _activeTab == 'Daily'
                            ? '${context.tr('common_today')}: ${summary?.todayCompletedTrips ?? 0}'
                            : '${context.tr('common_total')}: ${summary?.completedTrips ?? 0}',
                      ),
                    ),
                  ],
                ),

                const SizedBox(height: 16),

                _buildStatCard(
                  icon: Icons.trending_up_rounded,
                  label: context.tr('earnings_monthly_earnings'),
                  value: '${summary?.monthFormatted ?? '0.00'} ETB',
                ),

                const SizedBox(height: 32),

                // Earnings List
                transactionsAsync.when(
                  data: (transactions) => Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      ...transactions
                          .where((t) => t.isCredit)
                          .take(5)
                          .map(
                            (t) => _buildTransactionItem(
                              icon: Icons.local_shipping_outlined,
                              title: t.description.isNotEmpty
                                  ? t.description
                                  : context.tr('earnings_trip_earning'),
                              subtitle: _formatDate(t.createdAt),
                              amount: '+${t.amount.toStringAsFixed(2)} ETB',
                              isPositive: true,
                            ),
                          ),

                      if (transactions.where((t) => t.isDebit).isNotEmpty) ...[
                        const SizedBox(height: 24),
                        _buildSectionHeader(context.tr('earnings_payouts')),
                        ...transactions
                            .where((t) => t.isDebit)
                            .take(5)
                            .map(
                              (t) => _buildTransactionItem(
                                icon: t.category == 'withdrawal'
                                    ? Icons.account_balance_outlined
                                    : Icons.phone_android_rounded,
                                title: t.description.isNotEmpty
                                    ? t.description
                                    : context.tr('earnings_withdrawal'),
                                subtitle: _formatDate(t.createdAt),
                                amount: '-${t.amount.toStringAsFixed(2)} ETB',
                                isPositive: false,
                              ),
                            ),
                      ],

                      const SizedBox(height: 40),
                    ],
                  ),
                  loading: () => const Padding(
                    padding: EdgeInsets.symmetric(vertical: 48),
                    child: Center(child: CircularProgressIndicator()),
                  ),
                  error: (error, _) => Padding(
                    padding: const EdgeInsets.symmetric(vertical: 32),
                    child: Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            Icons.cloud_off,
                            size: 40,
                            color: colors.outline,
                          ),
                          const SizedBox(height: 12),
                          Text(
                            context.tr('earnings_load_transactions_error'),
                            style: TextStyle(color: colors.secondaryText),
                          ),
                          const SizedBox(height: 8),
                          TextButton.icon(
                            onPressed: () =>
                                ref.invalidate(transactionsProvider),
                            icon: const Icon(Icons.refresh, size: 18),
                            label: Text(context.tr('common_retry')),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (error, _) => Center(
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(Icons.cloud_off, size: 48, color: context.appColors.outline),
            const SizedBox(height: 12),
            Text(
              context.tr('earnings_load_error'),
              style: TextStyle(color: context.appColors.secondaryText),
            ),
            const SizedBox(height: 8),
            TextButton.icon(
              onPressed: () => ref.invalidate(earningsSummaryProvider),
              icon: const Icon(Icons.refresh, size: 18),
              label: Text(context.tr('common_retry')),
            ),
          ],
        ),
      ),
    );
  }

  String _formatDate(DateTime dt) {
    final now = DateTime.now();
    final diff = now.difference(dt);
    if (diff.inMinutes < 1) return context.tr('common_just_now');
    if (diff.inHours < 1) return context.tr('common_m_ago').replaceAll('{min}', diff.inMinutes.toString());
    if (diff.inDays < 1) {
      final hour = dt.hour.toString().padLeft(2, '0');
      final minute = dt.minute.toString().padLeft(2, '0');
      return '${context.tr('common_today')}, $hour:$minute';
    }
    return '${dt.day}/${dt.month}/${dt.year}';
  }

  Widget _buildToggleButton(String label, String tabKey) {
    final colors = context.appColors;
    bool isActive = _activeTab == tabKey;
    return Expanded(
      child: GestureDetector(
        onTap: () => setState(() => _activeTab = tabKey),
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 12),
          decoration: BoxDecoration(
            color: isActive ? colors.surface : Colors.transparent,
            borderRadius: BorderRadius.circular(12),
            boxShadow: isActive ? AppShadows.light : null,
          ),
          child: Text(
            label,
            textAlign: TextAlign.center,
            style: TextStyle(
              color: isActive ? colors.primaryAction : colors.secondaryText,
              fontWeight: isActive ? FontWeight.w800 : FontWeight.w600,
              fontSize: 14,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildStatCard({
    required IconData icon,
    required String label,
    required String value,
  }) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: colors.outline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: colors.accent, size: 24),
          const SizedBox(height: 12),
          Text(
            label,
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w800,
              color: colors.secondaryText,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            value,
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              color: colors.primaryText,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildSectionHeader(String title) {
    final colors = context.appColors;
    return Padding(
      padding: const EdgeInsets.only(bottom: 16.0),
      child: Text(
        title,
        style: TextStyle(
          fontSize: 20,
          fontWeight: FontWeight.w800,
          color: colors.primaryText,
        ),
      ),
    );
  }

  Widget _buildTransactionItem({
    required IconData icon,
    required String title,
    required String subtitle,
    required String amount,
    required bool isPositive,
  }) {
    final colors = context.appColors;
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: colors.outline),
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: colors.selectedSurface,
              shape: BoxShape.circle,
            ),
            child: Icon(icon, color: colors.accent, size: 20),
          ),
          const SizedBox(width: 16),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    color: colors.primaryText,
                  ),
                ),
                Text(
                  subtitle,
                  style: TextStyle(
                    fontSize: 12,
                    color: colors.secondaryText,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
          Text(
            amount,
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: isPositive ? colors.success : colors.danger,
            ),
          ),
        ],
      ),
    );
  }
}
