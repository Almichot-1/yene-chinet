import 'package:flutter/material.dart';
import 'package:pinput/pinput.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/localization/app_localizations.dart';
import '../../../../core/safe_tr.dart';
import '../../providers/auth_provider.dart';
import '../../../../core/theme/app_theme_tokens.dart';

class ResetPasswordScreen extends ConsumerStatefulWidget {
  const ResetPasswordScreen({super.key});

  @override
  ConsumerState<ResetPasswordScreen> createState() =>
      _ResetPasswordScreenState();
}

class _ResetPasswordScreenState extends ConsumerState<ResetPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _tokenController = TextEditingController();
  final _phoneController = TextEditingController();
  final _newPasswordController = TextEditingController();
  bool _obscurePassword = true;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final arg = ModalRoute.of(context)?.settings.arguments;
    if (_phoneController.text.isEmpty && arg is String && arg.isNotEmpty) {
      _phoneController.text = arg;
    }
  }

  @override
  void dispose() {
    _tokenController.dispose();
    _phoneController.dispose();
    _newPasswordController.dispose();
    super.dispose();
  }

  Future<void> _resetPassword(AppSemanticColors appColors) async {
    if (!(_formKey.currentState?.validate() ?? false)) return;

    final result = await ref
        .read(authProvider.notifier)
        .resetPassword(
          token: _tokenController.text.trim(),
          phone: _phoneController.text.trim(),
          newPassword: _newPasswordController.text,
        );

    if (!mounted) return;

    if (result.success) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('auth.reset.success')),
          backgroundColor: appColors.success,
        ),
      );
      Navigator.pushNamedAndRemoveUntil(context, '/login', (route) => false);
      return;
    }

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(safeTr(context, result.errorMessage, fallback: 'auth.reset.failure')),
        backgroundColor: appColors.danger,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authProvider);
    final appColors = context.appColors;

    final defaultPinTheme = PinTheme(
      width: 56,
      height: 56,
      textStyle: TextStyle(
        fontSize: 22,
        color: appColors.primaryText,
        fontWeight: FontWeight.w600,
      ),
      decoration: BoxDecoration(
        color: appColors.surface,
        border: Border.all(color: appColors.primaryText.withValues(alpha: 0.2)),
        borderRadius: BorderRadius.circular(16),
      ),
    );

    final focusedPinTheme = defaultPinTheme.copyDecorationWith(
      border: Border.all(color: appColors.accent, width: 2),
      borderRadius: BorderRadius.circular(16),
    );

    final errorPinTheme = defaultPinTheme.copyDecorationWith(
      border: Border.all(color: appColors.danger, width: 1.5),
      borderRadius: BorderRadius.circular(16),
    );

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      appBar: AppBar(
        title: Text(
          context.tr('auth.reset.title'),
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
                  context.tr('auth.reset.heading'),
                  style: TextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.w800,
                    color: appColors.primaryText,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  context.tr('auth.reset.description'),
                  style: TextStyle(
                    color: appColors.secondaryText,
                    fontSize: 14,
                  ),
                ),
                const SizedBox(height: 24),
                Center(
                  child: Pinput(
                    length: 6,
                    controller: _tokenController,
                    defaultPinTheme: PinTheme(
                      width: 50,
                      height: 56,
                      textStyle: TextStyle(
                        fontSize: 20,
                        color: appColors.primaryText,
                        fontWeight: FontWeight.w700,
                      ),
                      decoration: BoxDecoration(
                        color: appColors.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: appColors.outline),
                      ),
                    ),
                    focusedPinTheme: PinTheme(
                      width: 50,
                      height: 56,
                      textStyle: TextStyle(
                        fontSize: 20,
                        color: appColors.primaryText,
                        fontWeight: FontWeight.w700,
                      ),
                      decoration: BoxDecoration(
                        color: appColors.surface,
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: appColors.primaryAction,
                          width: 2,
                        ),
                      ),
                    ),
                    validator: (value) {
                      if (value == null ||
                          value.trim().isEmpty ||
                          value.length < 6) {
                        return context.tr('auth.reset.tokenRequired');
                      }
                      return null;
                    },
                  ),
                ),
                const SizedBox(height: 24),
                TextFormField(
                  controller: _phoneController,
                  keyboardType: TextInputType.phone,
                  decoration: InputDecoration(
                    labelText: context.tr('auth.login.phoneLabel'),
                    prefixIcon: const Icon(Icons.phone),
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
                const SizedBox(height: 16),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Padding(
                    padding: const EdgeInsets.only(left: 4, bottom: 8),
                    child: Text(
                      context.tr('auth.reset.newPassword').replaceAll('Password', 'PIN Code'),
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: appColors.secondaryText,
                      ),
                    ),
                  ),
                ),
                Pinput(
                  length: 4,
                  controller: _newPasswordController,
                  obscureText: _obscurePassword,
                  keyboardType: TextInputType.number,
                  defaultPinTheme: defaultPinTheme,
                  focusedPinTheme: focusedPinTheme,
                  errorPinTheme: errorPinTheme,
                  validator: (value) {
                    if (value == null || value.length != 4) {
                      return context.tr('auth.reset.newPasswordRequired').replaceAll('Password', '4-digit PIN');
                    }
                    return null;
                  },
                ),
                const SizedBox(height: 24),
                ElevatedButton(
                  onPressed: authState.isLoading
                      ? null
                      : () => _resetPassword(appColors),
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
                          context.tr('auth.reset.title'),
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
