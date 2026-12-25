import 'dart:async';
import 'package:flutter/material.dart';
import 'package:pinput/pinput.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';

class NationalIdOtpScreen extends StatefulWidget {
  final String nationalId;

  const NationalIdOtpScreen({super.key, required this.nationalId});

  @override
  State<NationalIdOtpScreen> createState() => _NationalIdOtpScreenState();
}

class _NationalIdOtpScreenState extends State<NationalIdOtpScreen> {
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

  void _verify() {
    final code = _pinController.text.trim();
    if (code.length != _otpLength) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(context.tr('otp_enter_code_msg'))));
      return;
    }

    Navigator.pop(context, true);
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    final defaultPinTheme = PinTheme(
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
    );

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(child: PageHeader(titleKey: 'otp_verify_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const SizedBox(height: 12),
                    Text(
                      context.tr('otp_verify_subtitle'),
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.w800,
                        color: appColors.primaryText,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      context
                          .tr('otp_sent_msg')
                          .replaceAll('{national_id}', widget.nationalId),
                      style: TextStyle(
                        fontSize: 14,
                        color: appColors.secondaryText,
                        height: 1.5,
                      ),
                    ),
                    const SizedBox(height: 32),
                    Center(
                      child: Pinput(
                        length: _otpLength,
                        controller: _pinController,
                        defaultPinTheme: defaultPinTheme,
                        focusedPinTheme: defaultPinTheme.copyWith(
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
                        onCompleted: (pin) => _verify(),
                      ),
                    ),
                    const SizedBox(height: 32),
                    ElevatedButton(
                      onPressed: _verify,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: appColors.primaryAction,
                        foregroundColor: Colors.white,
                        minimumSize: const Size(double.infinity, 56),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                      child: Text(
                        context.tr('otp_verify_button'),
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    const SizedBox(height: 24),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          "Didn't receive code? ",
                          style: TextStyle(color: appColors.secondaryText),
                        ),
                        _canResend
                            ? TextButton(
                                onPressed: () {
                                  _startTimer();
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    const SnackBar(
                                      content: Text('OTP Resent.'),
                                    ),
                                  );
                                },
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
            ),
          ),
        ],
      ),
    );
  }
}
