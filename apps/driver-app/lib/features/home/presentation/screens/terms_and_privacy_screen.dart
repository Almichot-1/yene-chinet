import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';

import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';

class TermsAndPrivacyScreen extends StatelessWidget {
  const TermsAndPrivacyScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
              child: PageHeader(titleKey: 'terms_privacy_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SizedBox(height: 16),
                    Text(
                      context.tr('terms_of_use'),
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                        color: colors.primaryText,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      context.tr('terms_of_use_body'),
                      style: TextStyle(
                        fontSize: 14,
                        color: colors.secondaryText,
                        height: 1.5,
                      ),
                    ),
                    const SizedBox(height: 22),
                    Text(
                      context.tr('privacy_policy'),
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                        color: colors.primaryText,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      context.tr('privacy_policy_body'),
                      style: TextStyle(
                        fontSize: 14,
                        color: colors.secondaryText,
                        height: 1.5,
                      ),
                    ),
                    const SizedBox(height: 22),
                    Text(
                      context.tr('terms_contact'),
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                        color: colors.primaryText,
                      ),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      context.tr('terms_contact_body'),
                      style: TextStyle(
                        fontSize: 14,
                        color: colors.secondaryText,
                        height: 1.5,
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
