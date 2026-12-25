import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';

import '../../../../core/app_routes.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';

class NationalIdVerificationScreen extends StatefulWidget {
  const NationalIdVerificationScreen({super.key});

  @override
  State<NationalIdVerificationScreen> createState() =>
      _NationalIdVerificationScreenState();
}

class _NationalIdVerificationScreenState
    extends State<NationalIdVerificationScreen> {
  final TextEditingController _fanController = TextEditingController();

  @override
  void dispose() {
    _fanController.dispose();
    super.dispose();
  }

  Future<void> _verifyNationalId() async {
    if (_fanController.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('id_enter_fan_error'))),
      );
      return;
    }

    final verified =
        await Navigator.pushNamed(
              context,
              AppRoutes.nationalIdOtp,
              arguments: _fanController.text.trim(),
            )
            as bool?;

    if (!mounted) return;

    if (verified == true) {
      Navigator.pop(context, true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
              child: PageHeader(titleKey: 'id_verification_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const SizedBox(height: 8),
                    Text(
                      context.tr('id_verification_subtitle'),
                      style: TextStyle(
                        fontSize: 14,
                        color: colors.secondaryText,
                        height: 1.5,
                      ),
                    ),
                    const SizedBox(height: 24),
                    TextFormField(
                      controller: _fanController,
                      keyboardType: TextInputType.number,
                      style: TextStyle(color: colors.primaryText),
                      decoration: InputDecoration(
                        labelText: context.tr('id_fan_number_label'),
                        hintText: context.tr('id_fan_number_hint'),
                      ),
                    ),
                    const SizedBox(height: 32),
                    ElevatedButton(
                      onPressed: _verifyNationalId,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: colors.primaryAction,
                        foregroundColor: Colors.white,
                        minimumSize: const Size(double.infinity, 56),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                      child: Text(
                        context.tr('id_verify_button'),
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                        ),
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
