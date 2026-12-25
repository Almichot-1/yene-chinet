import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/localization/app_localizations.dart';
import '../../../../core/safe_tr.dart';
import '../../providers/auth_provider.dart';
import '../../../../core/theme/app_theme_tokens.dart';

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _phoneController = TextEditingController();

  @override
  void dispose() {
    _phoneController.dispose();
    super.dispose();
  }

  Future<void> _requestReset(AppSemanticColors appColors) async {
    if (!(_formKey.currentState?.validate() ?? false)) return;

    final result = await ref
        .read(authProvider.notifier)
        .requestPasswordReset(_phoneController.text.trim());

    if (!mounted) return;

    if (result.success) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('auth.forgot.success')),
          backgroundColor: appColors.success,
        ),
      );
      Navigator.pushNamed(
        context,
        '/reset_password',
        arguments: _phoneController.text.trim(),
      );
      return;
    }

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(safeTr(context, result.errorMessage, fallback: 'auth.forgot.failure')),
        backgroundColor: appColors.danger,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authProvider);
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      appBar: AppBar(
        title: Text(
          context.tr('auth.forgot.title'),
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SizedBox(height: 8),
                Text(
                  context.tr('auth.forgot.heading'),
                  style: TextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w800,
                    color: appColors.primaryText,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  context.tr('auth.forgot.description'),
                  style: TextStyle(
                    color: appColors.secondaryText,
                    fontSize: 14,
                  ),
                ),
                const SizedBox(height: 24),
                TextFormField(
                  controller: _phoneController,
                  keyboardType: TextInputType.phone,
                  style: TextStyle(color: appColors.primaryText),
                  decoration: InputDecoration(
                    labelText: context.tr('auth.login.phoneLabel'),
                    labelStyle: TextStyle(color: appColors.secondaryText),
                    prefixIcon: Icon(
                      Icons.call_outlined,
                      color: appColors.accent,
                    ),
                    filled: true,
                    fillColor: appColors.surface,
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(16),
                      borderSide: BorderSide.none,
                    ),
                  ),
                  validator: (value) {
                    if (value == null || value.trim().isEmpty) {
                      return context.tr('auth.forgot.phoneRequired');
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 24),
                ElevatedButton(
                  onPressed: authState.isLoading
                      ? null
                      : () => _requestReset(appColors),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: appColors.primaryAction,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 18),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                  ),
                  child: authState.isLoading
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : Text(
                          context.tr('auth.forgot.sendCode'),
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
