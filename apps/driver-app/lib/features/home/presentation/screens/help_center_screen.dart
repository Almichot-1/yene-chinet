import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';

import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';

class HelpCenterScreen extends StatelessWidget {
  const HelpCenterScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
              child: PageHeader(titleKey: 'help_center_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: ListView(
                padding: const EdgeInsets.all(20),
                children: [
          _FaqCard(
            question: context.tr('help_faq_1_q'),
            answer:
                context.tr('help_faq_1_a'),
          ),
          _FaqCard(
            question: context.tr('help_faq_2_q'),
            answer:
                context.tr('help_faq_2_a'),
          ),
          _FaqCard(
            question: context.tr('help_faq_3_q'),
            answer:
                context.tr('help_faq_3_a'),
          ),
          _FaqCard(
            question: context.tr('help_faq_4_q'),
            answer:
                context.tr('help_faq_4_a'),
          ),
        ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _FaqCard extends StatelessWidget {
  final String question;
  final String answer;

  const _FaqCard({required this.question, required this.answer});

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Container(
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
        boxShadow: AppShadows.heavy,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            question,
            style: TextStyle(
              color: colors.primaryText,
              fontSize: 15,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 10),
          Text(
            answer,
            style: TextStyle(
              color: colors.secondaryText,
              fontSize: 13,
              height: 1.5,
            ),
          ),
        ],
      ),
    );
  }
}
