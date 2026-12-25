import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:pinput/pinput.dart';
import '../../../../core/localization/app_localizations.dart';
import 'package:http/http.dart' as http;
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/safe_tr.dart';
import '../../../../core/config.dart';
import '../../../../core/envelope.dart';

class SignupScreen extends StatefulWidget {
  const SignupScreen({super.key});

  @override
  State<SignupScreen> createState() => _SignupScreenState();
}

class _SignupScreenState extends State<SignupScreen> {
  static final _registerUrl = '$baseUrl/auth/register';

  final _formKey = GlobalKey<FormState>();
  final _fullNameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  bool _obscurePassword = true;
  bool _isSubmitting = false;
  bool _acceptedTerms = false;

  @override
  void dispose() {
    _fullNameController.dispose();
    _phoneController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();

    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Theme(
      data: AppTheme.lightTheme,
      child: Builder(
        builder: (context) {
          final colors = context.appColors;
          final screenHeight = MediaQuery.of(context).size.height;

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
      body: Container(
        width: double.infinity,
        height: double.infinity,
        decoration: const BoxDecoration(
          image: DecorationImage(
            image: AssetImage('assets/images/auth_background.webp'),
            fit: BoxFit.cover,
          ),
        ),
        child: Container(
          decoration: const BoxDecoration(
            color: Colors.transparent,
          ),
          child: SafeArea(
            child: SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  minHeight: screenHeight - MediaQuery.of(context).padding.top,
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 24.0),
                  child: IntrinsicHeight(
                child: Column(
                  children: [
                    const Spacer(flex: 3),

                    // White Card Container
                    Container(
                      padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
                        decoration: BoxDecoration(
                          color: Colors.white.withOpacity(0.05),
                          borderRadius: BorderRadius.circular(20),
                          border: Border.all(
                            color: Colors.white.withOpacity(0.2),
                            width: 1.5,
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Center(
                              child: Text(
                                context.tr('auth_signup_create_account'),
                                style: const TextStyle(
                                  fontSize: 22,
                                  fontWeight: FontWeight.w900,
                                  color: Colors.orange,
                                ),
                              ),
                            ),

                            const SizedBox(height: 12),

                            Form(
                              key: _formKey,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  _buildLabel(context.tr('auth_signup_full_name'), colors.primaryText),
                                  _buildTextField(
                                    controller: _fullNameController,
                                    hint: context.tr('auth_signup_full_name_hint'),
                                    icon: Icons.person_outline_rounded,
                                    validator: (value) {
                                      if (value == null ||
                                          value.trim().isEmpty) {
                                        return context.tr('auth_signup_full_name_req');
                                      }
                                      return null;
                                    },
                                  ),

                                  const SizedBox(height: 16),

                                  _buildLabel(context.tr('auth_phone_label'), colors.primaryText),
                                  _buildPhoneField(),

                                  const SizedBox(height: 16),



                                  _buildLabel(context.tr('auth_pass_label').replaceAll('Password', 'PIN Code'), colors.primaryText),
                                  Pinput(
                                    length: 4,
                                    controller: _passwordController,
                                    obscureText: _obscurePassword,
                                    keyboardType: TextInputType.number,
                                    defaultPinTheme: defaultPinTheme,
                                    focusedPinTheme: focusedPinTheme,
                                    errorPinTheme: errorPinTheme,
                                    validator: (value) {
                                      if (value == null || value.length != 4) {
                                        return context.tr('auth_pass_req').replaceAll('Password', '4-digit PIN');
                                      }
                                      return null;
                                    },
                                  ),

                                  const SizedBox(height: 16),

                                  _buildLabel(context.tr('auth_confirm_pass_label').replaceAll('Password', 'PIN Code'), colors.primaryText),
                                  Pinput(
                                    length: 4,
                                    controller: _confirmPasswordController,
                                    obscureText: _obscurePassword,
                                    keyboardType: TextInputType.number,
                                    defaultPinTheme: defaultPinTheme,
                                    focusedPinTheme: focusedPinTheme,
                                    errorPinTheme: errorPinTheme,
                                    validator: (value) {
                                      final confirmPassword = value?.trim() ?? '';
                                      if (confirmPassword.isEmpty || confirmPassword.length != 4) {
                                        return context.tr('auth_confirm_pass_req').replaceAll('Password', '4-digit PIN');
                                      }
                                      if (confirmPassword != _passwordController.text.trim()) {
                                        return context.tr('auth_confirm_pass_mismatch');
                                      }
                                      return null;
                                    },
                                  ),

                                  const SizedBox(height: 16),

                                  _buildTermsSection(),

                                  const SizedBox(height: 32),

                                  // Sign Up Button
                                  ElevatedButton(
                                    onPressed: _isSubmitting
                                        ? null
                                        : _handleSignup,
                                    style: ElevatedButton.styleFrom(
                                      backgroundColor: colors.accent,
                                      foregroundColor: Colors.white,
                                      padding: const EdgeInsets.symmetric(
                                        vertical: 16,
                                      ),
                                      shape: RoundedRectangleBorder(
                                        borderRadius: BorderRadius.circular(16),
                                        side: BorderSide(
                                          color: Colors.white.withOpacity(0.2),
                                          width: 1,
                                        ),
                                      ),
                                      elevation: 4,
                                      shadowColor: colors.primaryAction
                                          .withOpacity(0.3),
                                    ),
                                    child: _isSubmitting
                                        ? const SizedBox(
                                            height: 20,
                                            width: 20,
                                            child: CircularProgressIndicator(
                                              strokeWidth: 2.5,
                                              valueColor:
                                                  AlwaysStoppedAnimation<Color>(
                                                    Colors.white,
                                                  ),
                                            ),
                                          )
                                        : Row(
                                            mainAxisAlignment:
                                                MainAxisAlignment.center,
                                            children: [
                                              Text(
                                                context.tr('auth_signup_button'),
                                                style: const TextStyle(
                                                  fontSize: 16,
                                                  fontWeight: FontWeight.w600,
                                                ),
                                              ),
                                              const SizedBox(width: 8),
                                              const Icon(
                                                Icons.arrow_forward_rounded,
                                                size: 20,
                                              ),
                                            ],
                                          ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 24),

                      // Login Link
                      Center(
                        child: Container(
                          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                          decoration: BoxDecoration(
                            color: Colors.white.withOpacity(0.05),
                            borderRadius: BorderRadius.circular(20),
                            border: Border.all(
                              color: colors.primaryText.withOpacity(0.2),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Text(
                                context.tr('auth_signup_already_have_account'),
                                style: TextStyle(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                              GestureDetector(
                                onTap: () => Navigator.pop(context),
                                child: Text(
                                  context.tr('auth_signup_login_link'),
                                  style: TextStyle(
                                    color: Colors.orange,
                                    fontWeight: FontWeight.w900,
                                    fontSize: 16,
                                    decoration: TextDecoration.underline,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const Spacer(),
                      const Center(
                        child: Text(
                          '© 2026 YeneChinet Logistics',
                          style: TextStyle(
                            color: Colors.white70,
                            fontSize: 12,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                      ),
                      const SizedBox(height: 20),
                    ],
                  ),
                ),
              ),
            ),
            ),
          ),
        ),
      ),
    );
        },
      ),
    );
  }

  Widget _buildLabel(String text, Color color) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8.0, left: 4.0),
      child: Text(
        text,
        style: const TextStyle(
          fontSize: 14,
          fontWeight: FontWeight.w700,
          color: Colors.white,
        ),
      ),
    );
  }

  Widget _buildTextField({
    required TextEditingController controller,
    required String hint,
    required IconData icon,
    bool isPassword = false,
    TextInputType keyboardType = TextInputType.text,
    String? Function(String?)? validator,
  }) {
    final colors = context.appColors;
    return TextFormField(
      controller: controller,
      keyboardType: keyboardType,
      obscureText: isPassword ? _obscurePassword : false,
      validator: validator,
      style: TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w400,
        color: Colors.blue.shade900,
      ),
      decoration: InputDecoration(
        hintText: hint,
        hintStyle: TextStyle(
          color: Colors.blue.shade900.withOpacity(0.6),
          fontSize: 14,
          fontWeight: FontWeight.w400,
        ),
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colors.primaryText.withOpacity(0.2)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colors.primaryText.withOpacity(0.2)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: Colors.blue.shade900, width: 2),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Colors.red, width: 1.5),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Colors.red, width: 2),
        ),
        prefixIcon: Icon(icon, size: 20, color: Colors.blue.shade900),
        suffixIcon: isPassword
            ? IconButton(
                icon: Icon(
                  _obscurePassword
                      ? Icons.visibility_off_rounded
                      : Icons.visibility_rounded,
                  size: 20,
                  color: Colors.blue.shade900,
                ),
                onPressed: () =>
                    setState(() => _obscurePassword = !_obscurePassword),
              )
            : null,
        contentPadding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
        isDense: true,
      ),
    );
  }

  Widget _buildPhoneField() {
    final colors = context.appColors;
    return TextFormField(
      controller: _phoneController,
      keyboardType: TextInputType.phone,
      validator: (value) {
        final phone = value?.trim() ?? '';
        if (phone.isEmpty) {
          return context.tr('auth_phone_req');
        }
        if (phone.replaceAll(RegExp(r'\D'), '').length < 9) {
          return context.tr('auth_phone_invalid');
        }
        return null;
      },
      style: TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w400,
        color: Colors.blue.shade900,
      ),
      decoration: InputDecoration(
        hintText: context.tr('auth_signup_phone_hint'),
        hintStyle: TextStyle(
          color: Colors.blue.shade900.withOpacity(0.6),
          fontSize: 14,
          fontWeight: FontWeight.w400,
        ),
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colors.primaryText.withOpacity(0.2)),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: colors.primaryText.withOpacity(0.2)),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: Colors.blue.shade900, width: 2),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Colors.red, width: 1.5),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: Colors.red, width: 2),
        ),
        prefixIcon: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Row(
                children: [
                  Icon(Icons.call_outlined, size: 20, color: Colors.blue.shade900),
                  const SizedBox(width: 8),
                  Text(
                    '+251',
                    style: TextStyle(
                      fontWeight: FontWeight.w500,
                      color: Colors.blue.shade900,
                    ),
                  ),
                ],
              ),
            ),
            Container(width: 1, height: 24, color: Colors.blue.shade900.withOpacity(0.2)),
            const SizedBox(width: 12),
          ],
        ),
        contentPadding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
        isDense: true,
      ),
    );
  }

  Future<void> _handleSignup() async {
    if (!(_formKey.currentState?.validate() ?? false)) {
      return;
    }

    if (!_acceptedTerms) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('auth_signup_terms_msg')),
        ),
      );
      return;
    }

    setState(() => _isSubmitting = true);

    try {
      final phoneNumber = _buildPhoneNumber();

      final response = await http
          .post(
            Uri.parse(_registerUrl),
            headers: const {'Content-Type': 'application/json'},
            body: jsonEncode({
              'phone': phoneNumber,
              'password': _passwordController.text.trim(),
              'fullName': _fullNameController.text.trim(),
              'role': 'DRIVER',
            }),
          )
          .timeout(const Duration(seconds: 30));

      final responseBody = jsonDecode(response.body) as Map<String, dynamic>;
      if (!mounted) return;

      final success = responseBody['success'] == true;
      final serverMessage = envelopeMessage(responseBody);
      final message = (serverMessage != null && serverMessage.trim().isNotEmpty)
          ? safeTr(context, serverMessage, fallback: 'auth_signup_create_account')
          : context.tr(success ? 'auth_signup_success' : 'auth_signup_create_account');
      final registeredPhone =
          responseBody['data']?['user']?['phone']?.toString() ?? phoneNumber;

      if (response.statusCode >= 200 && response.statusCode < 300 && success) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(message),
            backgroundColor: context.appColors.success,
          ),
        );
        Navigator.pushNamed(context, '/otp', arguments: registeredPhone);
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(message),
          backgroundColor: context.appColors.danger,
        ),
      );
    } catch (error) {
      if (!mounted) {
        return;
      }
      final colors = context.appColors;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            NetworkErrorMapper.displayMessage(
              error,
              translate: (key) => context.tr(key),
            ),
          ),
          backgroundColor: colors.danger,
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _isSubmitting = false);
      }
    }
  }

  String _buildPhoneNumber() {
    final digits = _phoneController.text.replaceAll(RegExp(r'\D'), '');
    if (digits.isEmpty) {
      return '';
    }
    if (digits.startsWith('0')) {
      return digits;
    }
    if (digits.startsWith('251')) {
      return '+$digits';
    }
    return '0$digits';
  }

  Widget _buildTermsSection() {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Checkbox(
          value: _acceptedTerms,
          activeColor: Colors.orange,
          checkColor: Colors.white,
          side: const BorderSide(color: Colors.orange),
          onChanged: (value) async {
            if (value == true) {
              final accepted = await _showTermsAndConditionsDialog();
              if (!mounted) return;
              setState(() => _acceptedTerms = accepted);
              return;
            }
            setState(() => _acceptedTerms = false);
          },
        ),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(top: 12.0),
            child: Wrap(
              children: [
                Text(
                  context.tr('auth_signup_agree_to'),
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                GestureDetector(
                  onTap: () async {
                    final accepted = await _showTermsAndConditionsDialog();
                    if (!mounted) return;
                    setState(() => _acceptedTerms = accepted);
                  },
                  child: Text(
                    context.tr('auth_signup_terms_link'),
                    style: TextStyle(
                      color: Colors.orange,
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      decoration: TextDecoration.underline,
                    ),
                  ),
                ),
                Text(
                  '.',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Future<bool> _showTermsAndConditionsDialog() async {
    final controller = ScrollController();
    bool reachedBottom = false;

    final accepted = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) {
        return Theme(
          data: AppTheme.lightTheme,
          child: StatefulBuilder(
            builder: (context, setDialogState) {
              final colors = context.appColors;
              return Dialog(
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(20),
                ),
                backgroundColor: colors.surface,
                child: SizedBox(
                  width: 500,
                  height: 560,
                  child: Column(
                    children: [
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: colors.primaryAction,
                          borderRadius: const BorderRadius.only(
                            topLeft: Radius.circular(20),
                            topRight: Radius.circular(20),
                          ),
                        ),
                        child: Text(
                          context.tr('auth_signup_terms_title'),
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                            fontSize: 18,
                          ),
                        ),
                      ),
                      Expanded(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: NotificationListener<ScrollNotification>(
                            onNotification: (notification) {
                              if (!reachedBottom &&
                                  notification.metrics.pixels >=
                                      notification.metrics.maxScrollExtent - 24) {
                                setDialogState(() => reachedBottom = true);
                              }
                              return false;
                            },
                            child: Scrollbar(
                              controller: controller,
                              thumbVisibility: true,
                              child: SingleChildScrollView(
                                controller: controller,
                                child: Text(
                                  context.tr('auth_signup_terms_content'),
                                  style: TextStyle(
                                    fontSize: 13,
                                    height: 1.5,
                                    color: colors.primaryText,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                        child: Row(
                          children: [
                            Expanded(
                              child: OutlinedButton(
                                onPressed: () => Navigator.pop(context, false),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: colors.primaryAction,
                                ),
                                child: Text(context.tr('auth_signup_cancel')),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: ElevatedButton(
                                onPressed: reachedBottom
                                    ? () => Navigator.pop(context, true)
                                    : null,
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: colors.primaryAction,
                                  foregroundColor: Colors.white,
                                ),
                                child: Text(context.tr('auth_signup_accept')),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        );
      },
    );

    controller.dispose();
    return accepted ?? false;
  }


}
