import 'package:flutter/material.dart';

import '../../core/localization/app_localizations.dart';
import '../../core/session.dart';
import '../../core/widgets/common.dart';
import 'forgot_password_screen.dart';

/// Agents are created by admins (design 5.5 POST /admin/agents), so there is no sign-up.
class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _form = GlobalKey<FormState>();
  final _phone = TextEditingController();
  final _pin = TextEditingController();
  bool _busy = false;
  bool _obscure = true;

  @override
  void dispose() {
    _phone.dispose();
    _pin.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      await SessionScope.read(context).login(_phone.text, _pin.text);
    } on NotAnAgentException {
      if (mounted) showError(context, Exception(context.tr('login_not_agent')));
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Form(
              key: _form,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Image.asset('assets/images/yene_chinet_logo.png', height: 72),
                  const SizedBox(height: 16),
                  Text(context.tr('login_title'),
                      textAlign: TextAlign.center, style: Theme.of(context).textTheme.headlineSmall),
                  const SizedBox(height: 4),
                  Text(context.tr('login_subtitle'), textAlign: TextAlign.center),
                  const SizedBox(height: 28),
                  TextFormField(
                    controller: _phone,
                    keyboardType: TextInputType.phone,
                    decoration: InputDecoration(labelText: context.tr('field_phone'), hintText: '09XXXXXXXX'),
                    validator: (v) => (v == null || v.trim().length < 9) ? context.tr('error_phone') : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _pin,
                    obscureText: _obscure,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      labelText: context.tr('field_pin'),
                      suffixIcon: IconButton(
                        icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                        onPressed: () => setState(() => _obscure = !_obscure),
                      ),
                    ),
                    validator: (v) => (v == null || v.isEmpty) ? context.tr('error_required') : null,
                    onFieldSubmitted: (_) => _submit(),
                  ),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(
                      onPressed: () => Navigator.of(context)
                          .push(MaterialPageRoute<void>(builder: (_) => const ForgotPasswordScreen())),
                      child: Text(context.tr('login_forgot')),
                    ),
                  ),
                  const SizedBox(height: 8),
                  FilledButton(
                    onPressed: _busy ? null : _submit,
                    child: _busy
                        ? const SizedBox(height: 20, width: 20, child: CircularProgressIndicator(strokeWidth: 2))
                        : Text(context.tr('login_button')),
                  ),
                  const SizedBox(height: 16),
                  Text(context.tr('login_admin_hint'), textAlign: TextAlign.center, style: Theme.of(context).textTheme.bodySmall),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
