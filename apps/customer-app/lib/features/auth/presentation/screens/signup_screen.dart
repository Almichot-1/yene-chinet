import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pinput/pinput.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../providers/auth_provider.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/app_theme.dart';

class SignupScreen extends ConsumerStatefulWidget {
  const SignupScreen({super.key});

  @override
  ConsumerState<SignupScreen> createState() => _SignupScreenState();
}

class _SignupScreenState extends ConsumerState<SignupScreen> {
  final _fullNameController = TextEditingController();
  final _emailController = TextEditingController();
  final _phoneController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();
  final _companyNameController = TextEditingController();
  final _tinNumberController = TextEditingController();
  final _formKey = GlobalKey<FormState>();
  bool _obscurePassword = true;
  bool _acceptedTerms = false;
  String _selectedRole = 'customer';

  @override
  void dispose() {
    _fullNameController.dispose();
    _emailController.dispose();
    _phoneController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();
    _companyNameController.dispose();
    _tinNumberController.dispose();
    super.dispose();
  }

  void _signup() async {
    if (_formKey.currentState?.validate() ?? false) {
      if (!_acceptedTerms) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(context.tr('auth.signup.acceptTermsRequired')),
          ),
        );
        return;
      }

      final isCompany = _selectedRole == 'company';
      final name = isCompany
          ? _companyNameController.text.trim()
          : _fullNameController.text.trim();
      final emailInput = _emailController.text.trim();
      final success = await ref
          .read(authProvider.notifier)
          .register(
            name,
            _phoneController.text.trim(),
            _passwordController.text,
            email: emailInput.isNotEmpty ? emailInput : null,
            role: _selectedRole,
            companyName: isCompany ? _companyNameController.text.trim() : null,
            tinNumber: isCompany ? _tinNumberController.text.trim() : null,
          );

      if (success && mounted) {
        Navigator.pushNamed(context, '/otp');
      } else if (mounted) {
        final rawError = ref.read(authProvider).error;
        final message = rawError != null
            ? NetworkErrorMapper.localize(
                rawError,
                tr: (k) => context.tr(k),
              )
            : context.tr('auth.signup.failure');
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(message)));
      }
    }
  }

  Widget _buildRoleDropdown() {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Colors.white.withValues(alpha: 0.2)),
      ),
      child: DropdownButtonHideUnderline(
        child: DropdownButton<String>(
          value: _selectedRole,
          isExpanded: true,
          dropdownColor: const Color(0xFF1A1A2E),
          icon: const Icon(Icons.expand_more_rounded, color: Colors.white70),
          style: const TextStyle(
            color: Colors.white,
            fontSize: 15,
            fontWeight: FontWeight.w500,
          ),
          items: [
            DropdownMenuItem(
              value: 'customer',
              child: Text(context.tr('auth.signup.individual')),
            ),
            DropdownMenuItem(
              value: 'company',
              child: Text(context.tr('auth.signup.company')),
            ),
          ],
          onChanged: (value) {
            if (value != null) {
              setState(() => _selectedRole = value);
            }
          },
        ),
      ),
    );
  }

  Widget _buildLabel(String text) {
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
          color: Colors.blue.shade900.withValues(alpha: 0.6),
          fontSize: 14,
          fontWeight: FontWeight.w400,
        ),
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(
            color: Colors.blue.shade900.withValues(alpha: 0.2),
          ),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(
            color: Colors.blue.shade900.withValues(alpha: 0.2),
          ),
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
        contentPadding: const EdgeInsets.symmetric(
          vertical: 12,
          horizontal: 16,
        ),
        isDense: true,
      ),
    );
  }

  Widget _buildPhoneField() {
    return TextFormField(
      controller: _phoneController,
      keyboardType: TextInputType.phone,
      validator: (value) {
        final phone = value?.trim() ?? '';
        if (phone.isEmpty) return context.tr('auth.login.phoneRequired');
        if (phone.replaceAll(RegExp(r'\D'), '').length < 9) {
          return context.tr('auth.signup.phoneInvalid');
        }
        return null;
      },
      style: TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w400,
        color: Colors.blue.shade900,
      ),
      decoration: InputDecoration(
        hintText: '911 234 567',
        hintStyle: TextStyle(
          color: Colors.blue.shade900.withValues(alpha: 0.6),
          fontSize: 14,
          fontWeight: FontWeight.w400,
        ),
        filled: true,
        fillColor: Colors.white,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(
            color: Colors.blue.shade900.withValues(alpha: 0.2),
          ),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(
            color: Colors.blue.shade900.withValues(alpha: 0.2),
          ),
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
                  Icon(
                    Icons.call_outlined,
                    size: 20,
                    color: Colors.blue.shade900,
                  ),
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
            Container(
              width: 1,
              height: 24,
              color: Colors.blue.shade900.withValues(alpha: 0.2),
            ),
            const SizedBox(width: 12),
          ],
        ),
        contentPadding: const EdgeInsets.symmetric(
          vertical: 12,
          horizontal: 16,
        ),
        isDense: true,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Theme(
      data: AppTheme.lightTheme,
      child: Builder(
        builder: (context) {
          final authState = ref.watch(authProvider);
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
              border: Border.all(
                color: colors.primaryText.withValues(alpha: 0.2),
              ),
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
              child: SafeArea(
                child: SingleChildScrollView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  child: ConstrainedBox(
                    constraints: BoxConstraints(
                      minHeight:
                          screenHeight - MediaQuery.of(context).padding.top,
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 24.0),
                      child: IntrinsicHeight(
                        child: Column(
                          children: [
                            const Spacer(flex: 3),

                            // Form Card
                            Container(
                              padding: const EdgeInsets.fromLTRB(
                                20,
                                12,
                                20,
                                20,
                              ),
                              decoration: BoxDecoration(
                                color: Colors.white.withValues(alpha: 0.05),
                                borderRadius: BorderRadius.circular(20),
                                border: Border.all(
                                  color: Colors.white.withValues(alpha: 0.2),
                                  width: 1.5,
                                ),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Center(
                                    child: Text(
                                      context.tr('auth.signup.title'),
                                      style: TextStyle(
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
                                      crossAxisAlignment:
                                          CrossAxisAlignment.stretch,
                                      children: [
                                        _buildLabel(
                                          context.tr('auth.signup.accountType'),
                                        ),
                                        _buildRoleDropdown(),
                                        const SizedBox(height: 16),

                                        if (_selectedRole == 'company') ...[
                                          _buildLabel(
                                            context.tr(
                                              'auth.signup.companyName',
                                            ),
                                          ),
                                          _buildTextField(
                                            controller: _companyNameController,
                                            hint: context.tr(
                                              'auth.signup.companyNameHint',
                                            ),
                                            icon: Icons.business_outlined,
                                            validator: (value) {
                                              if (_selectedRole == 'company' &&
                                                  (value == null ||
                                                      value.trim().isEmpty)) {
                                                return context.tr(
                                                  'auth.signup.companyNameRequired',
                                                );
                                              }
                                              return null;
                                            },
                                          ),
                                          const SizedBox(height: 16),

                                          _buildLabel(
                                            context.tr('auth.signup.tinNumber'),
                                          ),
                                          _buildTextField(
                                            controller: _tinNumberController,
                                            hint: context.tr(
                                              'auth.signup.tinNumberHint',
                                            ),
                                            icon: Icons.receipt_outlined,
                                            validator: (value) {
                                              if (_selectedRole == 'company' &&
                                                  (value == null ||
                                                      value.trim().isEmpty)) {
                                                return context.tr(
                                                  'auth.signup.tinNumberRequired',
                                                );
                                              }
                                              return null;
                                            },
                                          ),
                                          const SizedBox(height: 16),
                                        ],

                                        if (_selectedRole != 'company') ...[
                                          _buildLabel(
                                            context.tr('auth.signup.fullName'),
                                          ),
                                          _buildTextField(
                                            controller: _fullNameController,
                                            hint: context.tr(
                                              'auth.signup.fullNameHint',
                                            ),
                                            icon: Icons.person_outline_rounded,
                                            validator: (value) {
                                              if (value == null ||
                                                  value.trim().isEmpty) {
                                                return context.tr(
                                                  'auth.signup.fullNameRequired',
                                                );
                                              }
                                              return null;
                                            },
                                          ),

                                          const SizedBox(height: 16),
                                        ],

                                        _buildLabel(
                                          context.tr('profile.emailAddress') +
                                              ' (Optional)',
                                        ),
                                        _buildTextField(
                                          controller: _emailController,
                                          hint: 'example@email.com',
                                          icon: Icons.email_outlined,
                                          keyboardType:
                                              TextInputType.emailAddress,
                                        ),

                                        const SizedBox(height: 16),

                                        _buildLabel(
                                          context.tr('auth.login.phoneLabel'),
                                        ),
                                        _buildPhoneField(),

                                        const SizedBox(height: 16),

                                        _buildLabel(
                                          context
                                              .tr('auth.login.passwordLabel')
                                              .replaceAll(
                                                'Password',
                                                'PIN Code',
                                              ),
                                        ),
                                        Pinput(
                                          length: 4,
                                          controller: _passwordController,
                                          obscureText: _obscurePassword,
                                          keyboardType: TextInputType.number,
                                          defaultPinTheme: defaultPinTheme,
                                          focusedPinTheme: focusedPinTheme,
                                          errorPinTheme: errorPinTheme,
                                          validator: (value) {
                                            if (value == null ||
                                                value.length != 4) {
                                              return context
                                                  .tr(
                                                    'auth.login.passwordRequired',
                                                  )
                                                  .replaceAll(
                                                    'Password',
                                                    '4-digit PIN',
                                                  );
                                            }
                                            return null;
                                          },
                                        ),

                                        const SizedBox(height: 16),

                                        _buildLabel(
                                          context
                                              .tr('auth.signup.confirmPassword')
                                              .replaceAll(
                                                'Password',
                                                'PIN Code',
                                              ),
                                        ),
                                        Pinput(
                                          length: 4,
                                          controller:
                                              _confirmPasswordController,
                                          obscureText: _obscurePassword,
                                          keyboardType: TextInputType.number,
                                          defaultPinTheme: defaultPinTheme,
                                          focusedPinTheme: focusedPinTheme,
                                          errorPinTheme: errorPinTheme,
                                          validator: (value) {
                                            final confirmPassword =
                                                value?.trim() ?? '';
                                            if (confirmPassword.isEmpty ||
                                                confirmPassword.length != 4) {
                                              return context
                                                  .tr(
                                                    'auth.signup.confirmPasswordRequired',
                                                  )
                                                  .replaceAll(
                                                    'Password',
                                                    '4-digit PIN',
                                                  );
                                            }
                                            if (confirmPassword !=
                                                _passwordController.text
                                                    .trim()) {
                                              return context.tr(
                                                'auth.signup.passwordMismatch',
                                              );
                                            }
                                            return null;
                                          },
                                        ),

                                        const SizedBox(height: 16),

                                        _buildTermsSection(),

                                        const SizedBox(height: 32),

                                        // Sign Up Button
                                        ElevatedButton(
                                          onPressed: authState.isLoading
                                              ? null
                                              : _signup,
                                          style: ElevatedButton.styleFrom(
                                            backgroundColor: colors.accent,
                                            foregroundColor: Colors.white,
                                            padding: const EdgeInsets.symmetric(
                                              vertical: 16,
                                            ),
                                            shape: RoundedRectangleBorder(
                                              borderRadius:
                                                  BorderRadius.circular(16),
                                              side: BorderSide(
                                                color: Colors.white.withValues(
                                                  alpha: 0.2,
                                                ),
                                                width: 1,
                                              ),
                                            ),
                                            elevation: 4,
                                            shadowColor: colors.accent
                                                .withValues(alpha: 0.3),
                                          ),
                                          child: authState.isLoading
                                              ? const SizedBox(
                                                  height: 20,
                                                  width: 20,
                                                  child: CircularProgressIndicator(
                                                    strokeWidth: 2.5,
                                                    valueColor:
                                                        AlwaysStoppedAnimation<
                                                          Color
                                                        >(Colors.white),
                                                  ),
                                                )
                                              : Row(
                                                  mainAxisAlignment:
                                                      MainAxisAlignment.center,
                                                  children: [
                                                    Text(
                                                      context.tr(
                                                        'auth.signup.button',
                                                      ),
                                                      style: const TextStyle(
                                                        fontSize: 16,
                                                        fontWeight:
                                                            FontWeight.w600,
                                                      ),
                                                    ),
                                                    const SizedBox(width: 8),
                                                    const Icon(
                                                      Icons
                                                          .arrow_forward_rounded,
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
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 16,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: Colors.white.withValues(alpha: 0.05),
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(
                                    color: Colors.white.withValues(alpha: 0.2),
                                  ),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    Text(
                                      '${context.tr('auth.signup.alreadyHaveAccount')} ',
                                      style: TextStyle(
                                        color: Colors.white,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    GestureDetector(
                                      onTap: () => Navigator.pushNamed(
                                        context,
                                        '/login',
                                      ),
                                      child: Text(
                                        context.tr('auth.signup.login'),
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
                            Center(
                              child: Text(
                                context.tr('auth.login.copyright'),
                                style: const TextStyle(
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
          );
        },
      ),
    );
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
                  '${context.tr('auth.signup.termsAgreePrefix')} ',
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
                    context.tr('auth.signup.termsTitle'),
                    style: TextStyle(
                      color: Colors.orange,
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      decoration: TextDecoration.underline,
                    ),
                  ),
                ),
                const Text(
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
              final appColors = context.appColors;
              return Dialog(
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(20),
                ),
                backgroundColor: appColors.surface,
                child: SizedBox(
                  width: 500,
                  height: 560,
                  child: Column(
                    children: [
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: appColors.primaryAction,
                          borderRadius: const BorderRadius.only(
                            topLeft: Radius.circular(20),
                            topRight: Radius.circular(20),
                          ),
                        ),
                        child: Text(
                          context.tr('auth.signup.termsTitle'),
                          style: TextStyle(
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
                                      notification.metrics.maxScrollExtent -
                                          24) {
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
                                  context.tr('auth.signup.termsContent'),
                                  style: TextStyle(
                                    fontSize: 13,
                                    height: 1.5,
                                    color: appColors.primaryText,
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
                                  foregroundColor: appColors.primaryAction,
                                ),
                                child: Text(context.tr('common.cancel')),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: ElevatedButton(
                                onPressed: reachedBottom
                                    ? () => Navigator.pop(context, true)
                                    : null,
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: appColors.primaryAction,
                                  foregroundColor: Colors.white,
                                ),
                                child: Text(
                                  context.tr('auth.signup.termsAccept'),
                                ),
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
