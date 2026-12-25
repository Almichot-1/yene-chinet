import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:pinput/pinput.dart';
import '../../../../core/localization/app_localizations.dart';
import 'package:http/http.dart' as http;

import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/config.dart';
import '../../../../core/envelope.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/safe_tr.dart';

class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();
  final _newPasswordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  bool _otpSent = false;
  bool _obscureNewPassword = true;
  bool _obscureConfirmPassword = true;
  bool _isSending = false;
  bool _isResetting = false;

  static final _forgotPasswordUrl = '$baseUrl/auth/forgot-password';
  static final _resetPasswordUrl = '$baseUrl/auth/reset-password';

  @override
  void dispose() {
    _phoneController.dispose();
    _otpController.dispose();
    _newPasswordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  void _sendOtp() {
    _performSendOtp();
  }

  Future<void> _performSendOtp() async {
    final raw = _phoneController.text.trim();
    if (raw.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('auth_forgot_phone_req'))),
      );
      return;
    }

    final phone = _normalizePhoneNumber(raw);
    setState(() => _isSending = true);
    try {
      final resp = await http
          .post(
            Uri.parse(_forgotPasswordUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'phone': phone}),
          )
          .timeout(const Duration(seconds: 30));

      final body = (resp.body.isNotEmpty) ? jsonDecode(resp.body) : {};
      final success = body is Map && body['success'] == true && resp.statusCode < 300;
      final message = safeTr(
        context,
        body is Map<String, dynamic> ? envelopeMessage(body) : null,
        fallback: 'auth_forgot_otp_sent_msg',
      );

      if (success) {
        setState(() => _otpSent = true);
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(message)));
      } else {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(message)));
      }
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(
        content: Text(
          NetworkErrorMapper.displayMessage(
            err,
            translate: (key) => context.tr(key),
          ),
        ),
        backgroundColor: Colors.red,
      ));
    } finally {
      if (mounted) setState(() => _isSending = false);
    }
  }

  void _resetPassword() {
    _performResetPassword();
  }

  Future<void> _performResetPassword() async {
    final raw = _phoneController.text.trim();
    final otp = _otpController.text.trim();
    final newPass = _newPasswordController.text;
    final confirm = _confirmPasswordController.text;

    if (raw.isEmpty || otp.length != 6 || newPass.isEmpty || confirm.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('auth_forgot_fill_all')),
        ),
      );
      return;
    }

    if (newPass != confirm) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(context.tr('auth_forgot_mismatch'))));
      return;
    }

    final phone = _normalizePhoneNumber(raw);
    setState(() => _isResetting = true);
    try {
      final resp = await http
          .post(
            Uri.parse(_resetPasswordUrl),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'token': otp,
              'phone': phone,
              'newPassword': newPass,
            }),
          )
          .timeout(const Duration(seconds: 30));

      final body = (resp.body.isNotEmpty) ? jsonDecode(resp.body) : {};
      final success = body is Map && body['success'] == true && resp.statusCode < 300;
      final message = safeTr(
        context,
        body is Map<String, dynamic> ? envelopeMessage(body) : null,
        fallback: 'auth_forgot_reset_button',
      );

      if (success) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(message)));
        Navigator.pop(context);
      } else {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(message)));
      }
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(
        content: Text(
          NetworkErrorMapper.displayMessage(
            err,
            translate: (key) => context.tr(key),
          ),
        ),
        backgroundColor: Colors.red,
      ));
    } finally {
      if (mounted) setState(() => _isResetting = false);
    }
  }

  String _normalizePhoneNumber(String phoneNumber) {
    final digits = phoneNumber.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) return '';
    if (digits.startsWith('251') && digits.length > 3) {
      return '0${digits.substring(3)}';
    }
    if (digits.startsWith('0')) return digits;
    return '0$digits';
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    final defaultPinTheme = PinTheme(
      width: 56,
      height: 56,
      textStyle: TextStyle(
        fontSize: 22,
        color: Colors.blue.shade900,
        fontWeight: FontWeight.w600,
      ),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(color: colors.primaryText.withValues(alpha: 0.2)),
        borderRadius: BorderRadius.circular(12),
      ),
    );

    final focusedPinTheme = defaultPinTheme.copyDecorationWith(
      border: Border.all(color: Colors.blue.shade900, width: 2),
      borderRadius: BorderRadius.circular(12),
    );

    final errorPinTheme = defaultPinTheme.copyDecorationWith(
      border: Border.all(color: Colors.red, width: 1.5),
      borderRadius: BorderRadius.circular(12),
    );

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
              child: PageHeader(titleKey: 'auth_forgot_header')),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                  padding: const EdgeInsets.symmetric(horizontal: 24),
                  child: Form(
                    key: _formKey,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const SizedBox(height: 16),
                        Text(
                          context.tr('auth_forgot_reset_title'),
                          style: TextStyle(
                            fontSize: 28,
                            fontWeight: FontWeight.w900,
                            color: colors.primaryText,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          context.tr('auth_forgot_reset_desc'),
                          style: TextStyle(
                            fontSize: 14,
                            color: colors.secondaryText,
                            height: 1.5,
                          ),
                        ),
                        const SizedBox(height: 24),
                        _buildLabel(context.tr('auth_phone_label'), colors.secondaryText),
                        _buildField(
                          controller: _phoneController,
                          hintText: context.tr('auth_phone_hint'),
                          keyboardType: TextInputType.phone,
                  prefixIcon: Icons.phone_outlined,
                  prefixIconColor: colors.accent,
                ),
                const SizedBox(height: 16),
                ElevatedButton(
                  onPressed: _isSending ? null : _sendOtp,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: colors.primaryAction,
                    foregroundColor: Colors.white,
                    minimumSize: const Size(double.infinity, 54),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                  child: _isSending
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.5,
                            valueColor: AlwaysStoppedAnimation<Color>(
                              Colors.white,
                            ),
                          ),
                        )
                      : Text(
                          context.tr('auth_forgot_send_otp_button'),
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                ),
                const SizedBox(height: 24),
                _buildLabel(context.tr('auth_otp_label'), colors.secondaryText),
                _buildField(
                  controller: _otpController,
                  hintText: context.tr('auth_otp_hint'),
                  keyboardType: TextInputType.number,
                  prefixIcon: Icons.lock_outline,
                  prefixIconColor: colors.accent,
                ),
                const SizedBox(height: 16),
                _buildLabel(context.tr('auth_new_pass_label').replaceAll('Password', 'PIN Code'), colors.secondaryText),
                Pinput(
                  length: 4,
                  controller: _newPasswordController,
                  obscureText: _obscureNewPassword,
                  keyboardType: TextInputType.number,
                  defaultPinTheme: defaultPinTheme,
                  focusedPinTheme: focusedPinTheme,
                  errorPinTheme: errorPinTheme,
                ),
                const SizedBox(height: 16),
                _buildLabel(context.tr('auth_confirm_pass_label').replaceAll('Password', 'PIN Code'), colors.secondaryText),
                Pinput(
                  length: 4,
                  controller: _confirmPasswordController,
                  obscureText: _obscureConfirmPassword,
                  keyboardType: TextInputType.number,
                  defaultPinTheme: defaultPinTheme,
                  focusedPinTheme: focusedPinTheme,
                  errorPinTheme: errorPinTheme,
                ),
                const SizedBox(height: 28),
                ElevatedButton(
                  onPressed: (!_otpSent || _isResetting)
                      ? null
                      : _resetPassword,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: colors.primaryAction,
                    foregroundColor: Colors.white,
                    minimumSize: const Size(double.infinity, 56),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                  child: _isResetting
                      ? const SizedBox(
                          height: 20,
                          width: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.5,
                            valueColor: AlwaysStoppedAnimation<Color>(
                              Colors.white,
                            ),
                          ),
                        )
                      : Text(
                          context.tr('auth_forgot_reset_button'),
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 16,
                          ),
                        ),
                ),
              ],
            ),
          ),
        ),
              ),
            ),
          ],
        ),
    );
  }

  Widget _buildLabel(String text, Color color) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 14,
          fontWeight: FontWeight.w700,
          color: color,
        ),
      ),
    );
  }

  Widget _buildField({
    required TextEditingController controller,
    required String hintText,
    required IconData prefixIcon,
    Color? prefixIconColor,
    TextInputType keyboardType = TextInputType.text,
    bool obscureText = false,
    Widget? suffixIcon,
  }) {
    final colors = context.appColors;
    return TextFormField(
      controller: controller,
      keyboardType: keyboardType,
      obscureText: obscureText,
      style: TextStyle(color: colors.primaryText, fontWeight: FontWeight.w600),
      decoration: InputDecoration(
        hintText: hintText,
        hintStyle: TextStyle(color: colors.secondaryText),
        prefixIcon: Icon(
          prefixIcon,
          color: prefixIconColor ?? colors.secondaryText,
        ),
        suffixIcon: suffixIcon,
        filled: true,
        fillColor: colors.surface,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colors.outline),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colors.outline),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colors.primaryAction, width: 2),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Colors.red, width: 1.5),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Colors.red, width: 2),
        ),
      ),
    );
  }
}
