import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pinput/pinput.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../providers/auth_provider.dart';
import '../../../../core/theme/app_theme_tokens.dart';

class OtpVerificationScreen extends ConsumerStatefulWidget {
  const OtpVerificationScreen({super.key});

  @override
  ConsumerState<OtpVerificationScreen> createState() =>
      _OtpVerificationScreenState();
}

class _OtpVerificationScreenState extends ConsumerState<OtpVerificationScreen> {
  final _pinController = TextEditingController();
  final int _otpLength = 6;

  int _timerSeconds = 60;
  Timer? _timer;
  bool _canResend = false;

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

  void _verifyOtp(AppSemanticColors appColors) async {
    final otp = _pinController.text.trim();
    if (otp.length != _otpLength) return;

    final result = await ref.read(authProvider.notifier).verifyOtp(otp);

    if (result.success && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('auth.otp.success')),
          backgroundColor: appColors.success,
        ),
      );
      await Future.delayed(const Duration(milliseconds: 450));
      if (!mounted) return;
      // Pop all auth screens (login, signup, otp) — caller resumes below
      Navigator.of(context).popUntil((route) =>
        route.settings.name != '/login' &&
        route.settings.name != '/signup' &&
        route.settings.name != '/otp'
      );
    } else if (mounted) {
      final rawError = ref.read(authProvider).error;
      final message = rawError != null
          ? NetworkErrorMapper.localize(
              rawError,
              tr: (k) => context.tr(k),
            )
          : context.tr('auth.otp.invalid');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(message), backgroundColor: appColors.danger),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authProvider);
    final phoneNumber =
        authState.tempPhone ?? context.tr('auth.otp.unknownNumber');
    final appColors = context.appColors;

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
      appBar: AppBar(
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          onPressed: () => Navigator.pop(context),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 24.0, vertical: 16.0),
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
                          Icons.message_outlined,
                          color: appColors.primaryAction,
                          size: 36,
                        ),
                      ),
                    ),
                    const SizedBox(height: 24),
                    Text(
                      context.tr('auth.otp.heading'),
                      style: TextStyle(
                        fontSize: 26,
                        fontWeight: FontWeight.bold,
                        color: appColors.primaryText,
                      ),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 12),
                    Text(
                      context.tr('auth.otp.sentTo'),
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
                        width: 56,
                        height: 64,
                        textStyle: TextStyle(
                          fontSize: 20,
                          color: appColors.primaryText,
                          fontWeight: FontWeight.w700,
                        ),
                        decoration: BoxDecoration(
                          color: appColors.surfaceVariant,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: Colors.transparent),
                        ),
                      ),
                      focusedPinTheme: defaultPinTheme.copyWith(
                        width: 56,
                        height: 64,
                        decoration: BoxDecoration(
                          color: appColors.surface,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(
                            color: appColors.primaryAction,
                            width: 2,
                          ),
                        ),
                      ),
                      errorPinTheme: defaultPinTheme.copyDecorationWith(
                        border: Border.all(color: appColors.danger),
                      ),
                      onCompleted: (pin) => _verifyOtp(appColors),
                    ),
                    const SizedBox(height: 32),
                    ElevatedButton(
                      onPressed:
                          (authState.isLoading ||
                              _pinController.text.length < _otpLength)
                          ? null
                          : () => _verifyOtp(appColors),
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
                              height: 20,
                              width: 20,
                              child: CircularProgressIndicator(
                                color: Colors.white,
                                strokeWidth: 2,
                              ),
                            )
                          : Text(
                              context.tr('auth.otp.verify'),
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                    ),
                    const SizedBox(height: 20),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          '${context.tr('auth.otp.didNotReceive')} ',
                          style: TextStyle(color: appColors.secondaryText),
                        ),
                        _canResend
                            ? TextButton(
                                onPressed: () async {
                                  _startTimer();
                                  final messenger = ScaffoldMessenger.of(context);
                                  final resentText = context.tr('auth.otp.resent');
                                  final result = await ref
                                      .read(authProvider.notifier)
                                      .resendOtp();
                                  if (!mounted) return;
                                  messenger.showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        result.success
                                            ? resentText
                                            : (result.errorMessage ?? resentText),
                                      ),
                                    ),
                                  );
                                },
                                child: Text(
                                  context.tr('auth.otp.resendCode'),
                                  style: TextStyle(
                                    color: appColors.primaryAction,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              )
                            : Text(
                                '${context.tr('auth.otp.resendIn')} ${_timerSeconds.toString().padLeft(2, '0')}s',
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
    );
  }
}
