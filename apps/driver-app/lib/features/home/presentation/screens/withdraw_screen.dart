import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../providers/earnings_provider.dart';

class WithdrawScreen extends ConsumerStatefulWidget {
  final double availableBalance;
  final double pendingWithdrawalTotal;

  const WithdrawScreen({
    super.key,
    required this.availableBalance,
    this.pendingWithdrawalTotal = 0,
  });

  @override
  ConsumerState<WithdrawScreen> createState() => _WithdrawScreenState();
}

class _WithdrawScreenState extends ConsumerState<WithdrawScreen> {
  final _amountController = TextEditingController();
  String _selectedMethod = 'bank_transfer';
  final _accountNumberController = TextEditingController();
  final _accountHolderController = TextEditingController();
  String? _selectedBankName;
  final _phoneController = TextEditingController();
  bool _isSubmitting = false;

  static const _bankOptions = [
    'Commercial Bank of Ethiopia (CBE)',
    'Awash Bank',
    'Abyssinia Bank',
    'Dashen Bank',
  ];

  @override
  void dispose() {
    _amountController.dispose();
    _accountNumberController.dispose();
    _accountHolderController.dispose();
    _phoneController.dispose();
    super.dispose();
  }

  Future<void> _submitWithdraw() async {
    final amountText = _amountController.text.trim();
    final amount = double.tryParse(amountText);

    if (amount == null || amount <= 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('withdraw_enter_valid_amount'))),
      );
      return;
    }

    if (!RegExp(r'^\d+(\.\d{1,2})?$').hasMatch(amountText)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('withdraw_two_decimals'))),
      );
      return;
    }

    if (amount < 10) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            context
                .tr('withdraw_min_amount')
                .replaceAll('{amount}', '10'),
          ),
        ),
      );
      return;
    }

    if (amount > widget.availableBalance) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('withdraw_insufficient_balance'))),
      );
      return;
    }

    if (_selectedMethod == 'bank_transfer' &&
        _accountNumberController.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('withdraw_enter_account_number'))),
      );
      return;
    }

    if (_selectedMethod == 'bank_transfer' && _selectedBankName == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('withdraw_enter_bank_name'))),
      );
      return;
    }

    if (_selectedMethod == 'mobile_money' &&
        _phoneController.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('withdraw_enter_phone_number'))),
      );
      return;
    }

    if (_selectedMethod == 'mobile_money') {
      final phoneRegex = RegExp(r'^\+251[0-9]{9}$|^0[0-9]{9}$');
      if (!phoneRegex.hasMatch(_phoneController.text.trim())) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(context.tr('withdraw_enter_valid_phone')),
          ),
        );
        return;
      }
    }

    setState(() => _isSubmitting = true);

    try {
      final notifier = ref.read(withdrawProvider);
      final result = await notifier.withdraw(
        amount: amount,
        method: _selectedMethod,
        accountNumber: _accountNumberController.text.trim().isNotEmpty
            ? _accountNumberController.text.trim()
            : null,
        accountHolder: _accountHolderController.text.trim().isNotEmpty
            ? _accountHolderController.text.trim()
            : null,
        bankName: _selectedBankName,
        phone: _phoneController.text.trim().isNotEmpty
            ? _phoneController.text.trim()
            : null,
      );

      if (!mounted) return;

      if (result.withdrawal.isPending) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(context.tr('withdraw_success')),
            backgroundColor: Colors.green,
          ),
        );

        ref.invalidate(earningsSummaryProvider);
        ref.invalidate(walletBalanceProvider);
        ref.invalidate(walletProvider);
        ref.invalidate(withdrawalsProvider);
        ref.invalidate(transactionsProvider);

        Navigator.of(context).pop(true);
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              context
                  .tr('withdraw_failed_with_error')
                  .replaceAll('{error}', result.withdrawal.status),
            ),
            backgroundColor: Colors.red,
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            NetworkErrorMapper.displayMessage(
              e,
              translate: (key) => context.tr(key),
            ),
          ),
          backgroundColor: Colors.red,
        ),
      );
    } finally {
      if (mounted) setState(() => _isSubmitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Scaffold(
      body: Column(
        children: [
          const BrandedHeader(child: PageHeader(titleKey: 'withdraw_funds')),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
            Text(
              context.tr('withdraw_available_balance'),
              style: TextStyle(
                fontSize: 14,
                color: colors.secondaryText,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              '${widget.availableBalance.toStringAsFixed(2)} ETB',
              style: TextStyle(
                fontSize: 36,
                fontWeight: FontWeight.w900,
                color: colors.primaryAction,
              ),
            ),
            if (widget.pendingWithdrawalTotal > 0) ...[
              const SizedBox(height: 8),
              Text(
                context
                    .tr('withdraw_pending_approval')
                    .replaceAll(
                      '{amount}',
                      widget.pendingWithdrawalTotal.toStringAsFixed(2),
                    ),
                style: TextStyle(
                  fontSize: 13,
                  color: colors.secondaryText,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
            const SizedBox(height: 32),
            Text(
              context.tr('withdraw_method'),
              style: TextStyle(
                fontSize: 14,
                color: colors.secondaryText,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 12),
            _buildMethodOption('bank_transfer', context.tr('withdraw_bank_transfer'), Icons.account_balance),
            const SizedBox(height: 12),
            _buildMethodOption('mobile_money', context.tr('withdraw_mobile_money'), Icons.phone_android),
            const SizedBox(height: 24),
            Text(
              context.tr('withdraw_amount'),
              style: TextStyle(
                fontSize: 14,
                color: colors.secondaryText,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 8),
            TextField(
              controller: _amountController,
              keyboardType: TextInputType.numberWithOptions(decimal: true),
              decoration: InputDecoration(
                hintText: '0.00',
                prefixText: 'ETB ',
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                ),
              ),
            ),
            const SizedBox(height: 24),
            if (_selectedMethod == 'bank_transfer') ...[
              TextField(
                controller: _accountHolderController,
                decoration: InputDecoration(
                  hintText: context.tr('withdraw_account_holder_name'),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _accountNumberController,
                keyboardType: TextInputType.text,
                decoration: InputDecoration(
                  hintText: context.tr('withdraw_account_number_hint'),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              DropdownButtonFormField<String>(
                initialValue: _selectedBankName,
                hint: Text(context.tr('withdraw_bank_name_hint')),
                isExpanded: true,
                items: _bankOptions
                    .map((bank) => DropdownMenuItem(
                          value: bank,
                          child: Text(bank),
                        ))
                    .toList(),
                onChanged: (value) => setState(() {
                  _selectedBankName = value;
                }),
                decoration: InputDecoration(
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
              ),
            ],
            if (_selectedMethod == 'mobile_money') ...[
              TextField(
                controller: _phoneController,
                keyboardType: TextInputType.phone,
                decoration: InputDecoration(
                  hintText: context.tr('withdraw_phone_hint'),
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
              ),
            ],
            const SizedBox(height: 40),
            SizedBox(
              width: double.infinity,
              height: 56,
              child: ElevatedButton(
                onPressed: _isSubmitting ? null : _submitWithdraw,
                style: ElevatedButton.styleFrom(
                  backgroundColor: colors.primaryAction,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
                child: _isSubmitting
                    ? const SizedBox(
                        width: 24,
                        height: 24,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : Text(
                        context.tr('withdraw_button'),
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
              ),
            ),
          ],
        ),
      ),
              ),
            ),
          ],
        ),
    );
  }

  Widget _buildMethodOption(String value, String label, IconData icon) {
    final colors = context.appColors;
    final isSelected = _selectedMethod == value;
    return GestureDetector(
      onTap: () => setState(() => _selectedMethod = value),
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: isSelected ? colors.surfaceVariant : colors.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: isSelected ? colors.accent : colors.outline,
            width: isSelected ? 2 : 1.3,
          ),
        ),
        child: Row(
          children: [
            Icon(icon, color: colors.accent),
            const SizedBox(width: 12),
            Text(
              label,
              style: TextStyle(
                color: colors.primaryText,
                fontSize: 15,
                fontWeight: FontWeight.w700,
              ),
            ),
            const Spacer(),
            Icon(
              isSelected ? Icons.radio_button_checked : Icons.radio_button_off,
              color: isSelected ? colors.accent : colors.outline,
            ),
          ],
        ),
      ),
    );
  }
}
