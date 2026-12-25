import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pinput/pinput.dart';
import 'package:http/http.dart' as http;

import '../../../../core/localization/app_localizations.dart';
import '../../../../core/api_client.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/config.dart';
import '../../../../core/envelope.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/safe_tr.dart';
import '../../providers/auth_provider.dart';

class OtpVerificationScreen extends ConsumerStatefulWidget {
  final String? phoneNumber;

  const OtpVerificationScreen({super.key, this.phoneNumber});

  @override
  ConsumerState<OtpVerificationScreen> createState() =>
      _OtpVerificationScreenState();
}

class _OtpVerificationScreenState extends ConsumerState<OtpVerificationScreen> {
  static final _verifyOtpUrl = '$baseUrl/auth/otp/verify';
  static final _sendOtpUrl = '$baseUrl/auth/otp/send';

  final _pinController = TextEditingController();
  final int _otpLength = 6;

  int _timerSeconds = 60;
  Timer? _timer;
  bool _canResend = false;
  bool _isSubmitting = false;

  @override
  void initState() {
    super.initState();
    _startTimer();
  }

  void _startTimer() {
    setState(() {
      _timerSeconds = 60;
      _canResend = false;
    });
    _timer?.cancel();
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (_timerSeconds > 0) {
        setState(() {
          _timerSeconds--;
        });
      } else {
        setState(() {
          _canResend = true;
        });
        _timer?.cancel();
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _pinController.dispose();
    super.dispose();
  }

  Future<void> _handleVerifyOtp(AppSemanticColors colors) async {
    final code = _pinController.text.trim();
    if (code.length != _otpLength || code.contains(RegExp(r'\D'))) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(context.tr('auth_otp_req'))));
      return;
    }

    final phoneNumber = _normalizePhoneNumber(widget.phoneNumber ?? '');
    if (phoneNumber.isEmpty) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(context.tr('auth_phone_missing'))));
      return;
    }

    setState(() => _isSubmitting = true);

    try {
      final response = await http
          .post(
            Uri.parse(_verifyOtpUrl),
            headers: const {'Content-Type': 'application/json'},
            body: jsonEncode({'phone': phoneNumber, 'code': code}),
          )
          .timeout(const Duration(seconds: 30));

      final responseBody = jsonDecode(response.body) as Map<String, dynamic>;
      final success = responseBody['success'] == true;
      final message = safeTr(
        context,
        envelopeMessage(responseBody),
        fallback: 'auth_otp_verify',
      );
      final user = responseBody['data']?['user'];
      final tokens = responseBody['data']?['tokens'];

      if (!mounted) return;

      if (response.statusCode >= 200 &&
          response.statusCode < 300 &&
          success &&
          user is Map<String, dynamic> &&
          tokens is Map<String, dynamic>) {
        await ref
            .read(authSessionProvider)
            .saveSession(user: user, tokens: tokens);
        ref.read(authProvider.notifier).refreshSession();
        ref.read(authProvider.notifier).registerFcmToken();

        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(message), backgroundColor: colors.success),
        );
        await Future.delayed(const Duration(milliseconds: 450));
        if (!mounted) return;
        Navigator.pushNamedAndRemoveUntil(context, '/home', (_) => false);
        return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message), backgroundColor: colors.danger),
      );
    } catch (error) {
      if (!mounted) return;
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

  /// Real resend: POST /auth/otp/send (rate limited server-side: 1/min, 5/hour).
  Future<void> _resendOtp() async {
    final phoneNumber = _normalizePhoneNumber(widget.phoneNumber ?? '');
    if (phoneNumber.isEmpty) return;
    String text = 'OTP Resent.';
    try {
      final response = await http
          .post(
            Uri.parse(_sendOtpUrl),
            headers: const {'Content-Type': 'application/json'},
            body: jsonEncode({'phone': phoneNumber, 'purpose': 'REGISTER'}),
          )
          .timeout(const Duration(seconds: 30));
      if (response.statusCode >= 400) {
        final body = jsonDecode(response.body);
        if (body is Map<String, dynamic>) {
          text = envelopeMessage(body) ?? 'Could not resend the code.';
        }
      } else {
        _startTimer();
      }
    } catch (_) {
      text = 'Could not resend the code.';
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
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
    final appColors = context.appColors;
    final phoneNumber = widget.phoneNumber ?? '';

    final defaultPinTheme = PinTheme(
      width: 60,
      height: 60,
      textStyle: TextStyle(
        fontSize: 22,
        color: appColors.primaryText,
        fontWeight: FontWeight.w600,
      ),
      decoration: BoxDecoration(
        color: appColors.surfaceVariant,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.transparent),
      ),
    );

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
            child: PageHeader(titleKey: 'otp_phone_verify_title'),
          ),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(
                  horizontal: 24.0,
                  vertical: 16.0,
                ),
                child: Column(
                  children: [
                    const SizedBox(height: 16),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.symmetric(
                        vertical: 32.0,
                        horizontal: 24.0,
                      ),
                      decoration: BoxDecoration(
                        color: appColors.surface,
                        borderRadius: BorderRadius.circular(28),
                        boxShadow: const [
                          BoxShadow(
                            color: Color.fromRGBO(16, 80, 182, 0.08),
                            blurRadius: 30,
                            offset: Offset(0, 12),
                          ),
                        ],
                      ),
                      child: Column(
                        children: [
                          Container(
                            width: 84,
                            height: 84,
                            decoration: BoxDecoration(
                              color: appColors.surfaceVariant,
                              shape: BoxShape.circle,
                            ),
                            child: Center(
                              child: Icon(
                                Icons.verified_user_rounded,
                                color: appColors.primaryAction,
                                size: 36,
                              ),
                            ),
                          ),
                          const SizedBox(height: 24),
                          Text(
                            'Verify OTP',
                            style: TextStyle(
                              fontSize: 26,
                              fontWeight: FontWeight.bold,
                              color: appColors.primaryText,
                            ),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 12),
                          Text(
                            'Code sent to',
                            style: TextStyle(
                              fontSize: 16,
                              color: appColors.secondaryText,
                              height: 1.5,
                            ),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 8),
                          Text(
                            phoneNumber,
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                              color: appColors.primaryText,
                            ),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 32),
                          Pinput(
                            length: _otpLength,
                            controller: _pinController,
                            defaultPinTheme: defaultPinTheme.copyWith(
                              width: 50,
                              height: 56,
                              textStyle: TextStyle(
                                fontSize: 20,
                                color: appColors.primaryText,
                                fontWeight: FontWeight.w700,
                              ),
                              decoration: BoxDecoration(
                                color: appColors.surfaceVariant,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(color: Colors.transparent),
                              ),
                            ),
                            focusedPinTheme: defaultPinTheme.copyWith(
                              width: 50,
                              height: 56,
                              decoration: BoxDecoration(
                                color: appColors.surface,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: appColors.primaryAction,
                                  width: 1.8,
                                ),
                              ),
                            ),
                            errorPinTheme: defaultPinTheme.copyDecorationWith(
                              border: Border.all(color: appColors.danger),
                            ),
                            onCompleted: (pin) => _handleVerifyOtp(appColors),
                          ),
                          const SizedBox(height: 32),
                          ElevatedButton(
                            onPressed:
                                (_isSubmitting ||
                                    _pinController.text.length < _otpLength)
                                ? null
                                : () => _handleVerifyOtp(appColors),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: appColors.primaryAction,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 18),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(16),
                              ),
                              minimumSize: const Size.fromHeight(56),
                              elevation: 4,
                              shadowColor: appColors.primaryAction.withValues(
                                alpha: 0.4,
                              ),
                            ),
                            child: _isSubmitting
                                ? const SizedBox(
                                    height: 20,
                                    width: 20,
                                    child: CircularProgressIndicator(
                                      color: Colors.white,
                                      strokeWidth: 2,
                                    ),
                                  )
                                : const Text(
                                    'Verify',
                                    style: TextStyle(
                                      fontSize: 16,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                          ),
                          const SizedBox(height: 24),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(
                                "Didn't receive code? ",
                                style: TextStyle(
                                  color: appColors.secondaryText,
                                ),
                              ),
                              _canResend
                                  ? TextButton(
                                      onPressed: _resendOtp,
                                      child: Text(
                                        'Resend Code',
                                        style: TextStyle(
                                          color: appColors.primaryAction,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    )
                                  : Text(
                                      'Resend in ${_timerSeconds.toString().padLeft(2, '0')}s',
                                      style: TextStyle(
                                        color: appColors.primaryAction,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                            ],
                          ),
                        ],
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
}
