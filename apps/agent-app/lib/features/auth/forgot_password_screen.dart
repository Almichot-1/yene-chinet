import 'package:flutter/material.dart';

import '../../core/localization/app_localizations.dart';
import '../../core/session.dart';
import '../../core/widgets/common.dart';

/// POST /auth/forgot-password {phone} then POST /auth/reset-password {phone, token, newPassword}.
class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _phone = TextEditingController();
  final _code = TextEditingController();
  final _pin = TextEditingController();
  bool _codeSent = false;
  bool _busy = false;

  @override
  void dispose() {
    _phone.dispose();
    _code.dispose();
    _pin.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() action) async {
    setState(() => _busy = true);
    try {
      await action();
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sendCode() => _run(() async {
        if (_phone.text.trim().length < 9) throw Exception(context.tr('error_phone'));
        await SessionScope.read(context).api.post('/auth/forgot-password', body: {'phone': _phone.text.trim()}, noAuth: true);
        if (!mounted) return;
        setState(() => _codeSent = true);
        showInfo(context, context.tr('reset_code_sent'));
      });

  Future<void> _reset() => _run(() async {
        if (!RegExp(r'^\d{4}$').hasMatch(_pin.text)) throw Exception(context.tr('error_pin_format'));
        await SessionScope.read(context).api.post('/auth/reset-password', noAuth: true, body: {
          'phone': _phone.text.trim(),
          'token': _code.text.trim(),
          'newPassword': _pin.text,
        });
        if (!mounted) return;
        showInfo(context, context.tr('reset_done'));
        Navigator.of(context).pop();
      });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('reset_title'))),
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          TextField(
            controller: _phone,
            enabled: !_codeSent,
            keyboardType: TextInputType.phone,
            decoration: InputDecoration(labelText: context.tr('field_phone')),
          ),
          const SizedBox(height: 12),
          if (!_codeSent)
            FilledButton(onPressed: _busy ? null : _sendCode, child: Text(context.tr('reset_send_code')))
          else ...[
            TextField(
              controller: _code,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: context.tr('field_code')),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _pin,
              obscureText: true,
              keyboardType: TextInputType.number,
              maxLength: 4,
              decoration: InputDecoration(labelText: context.tr('field_new_pin')),
            ),
            const SizedBox(height: 12),
            FilledButton(onPressed: _busy ? null : _reset, child: Text(context.tr('reset_button'))),
          ],
        ],
      ),
    );
  }
}
