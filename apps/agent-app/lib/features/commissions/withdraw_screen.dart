import 'package:flutter/material.dart';

import '../../core/localization/app_localizations.dart';
import '../../core/utils.dart';
import '../../core/widgets/common.dart';
import '../agent_repository.dart';

/// POST /agents/me/withdrawals {amountSantim, method, ...} with an Idempotency-Key.
class WithdrawScreen extends StatefulWidget {
  final AgentRepository repo;
  final int? availableSantim;
  const WithdrawScreen({super.key, required this.repo, this.availableSantim});

  @override
  State<WithdrawScreen> createState() => _WithdrawScreenState();
}

class _WithdrawScreenState extends State<WithdrawScreen> {
  final _form = GlobalKey<FormState>();
  final _amount = TextEditingController();
  final _account = TextEditingController();
  final _holder = TextEditingController();
  final _bank = TextEditingController();
  final _phone = TextEditingController();
  String _method = 'mobile_money';
  bool _busy = false;
  // One key per screen, so a double tap or a retry cannot create two withdrawals.
  final String _idempotencyKey = uuidV4();

  @override
  void dispose() {
    for (final c in [_amount, _account, _holder, _bank, _phone]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      await widget.repo.withdraw(
        amountSantim: etbTextToSantim(_amount.text)!,
        method: _method,
        accountNumber: _method == 'bank_transfer' ? _account.text.trim() : null,
        accountHolder: _holder.text.trim(),
        bankName: _method == 'bank_transfer' ? _bank.text.trim() : null,
        phone: _method == 'mobile_money' ? _phone.text.trim() : null,
        idempotencyKey: _idempotencyKey,
      );
      if (!mounted) return;
      showInfo(context, context.tr('withdraw_done'));
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final available = widget.availableSantim;
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('withdraw_title'))),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (available != null) Text('${context.tr('wallet_available')}: ${formatSantim(available)}'),
            const SizedBox(height: 12),
            TextFormField(
              controller: _amount,
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: InputDecoration(labelText: context.tr('withdraw_amount'), suffixText: 'ETB'),
              validator: (v) {
                final s = etbTextToSantim(v ?? '');
                if (s == null || s <= 0) return context.tr('error_amount');
                if (available != null && s > available) return context.tr('error_amount_too_high');
                return null;
              },
            ),
            const SizedBox(height: 12),
            SegmentedButton<String>(
              segments: [
                ButtonSegment(value: 'mobile_money', label: Text(context.tr('method_mobile_money'))),
                ButtonSegment(value: 'bank_transfer', label: Text(context.tr('method_bank_transfer'))),
              ],
              selected: {_method},
              onSelectionChanged: (s) => setState(() => _method = s.first),
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _holder,
              decoration: InputDecoration(labelText: context.tr('withdraw_holder')),
              validator: (v) => (v == null || v.trim().isEmpty) ? context.tr('error_required') : null,
            ),
            const SizedBox(height: 12),
            if (_method == 'mobile_money')
              TextFormField(
                controller: _phone,
                keyboardType: TextInputType.phone,
                decoration: InputDecoration(labelText: context.tr('field_phone')),
                validator: (v) => (v == null || v.trim().length < 9) ? context.tr('error_phone') : null,
              )
            else ...[
              TextFormField(
                controller: _bank,
                decoration: InputDecoration(labelText: context.tr('withdraw_bank')),
                validator: (v) => (v == null || v.trim().isEmpty) ? context.tr('error_required') : null,
              ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _account,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(labelText: context.tr('withdraw_account')),
                validator: (v) => (v == null || v.trim().isEmpty) ? context.tr('error_required') : null,
              ),
            ],
            const SizedBox(height: 20),
            FilledButton(onPressed: _busy ? null : _submit, child: Text(context.tr('withdraw_submit'))),
          ],
        ),
      ),
    );
  }
}
