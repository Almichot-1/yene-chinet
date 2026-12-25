import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';

class SupportScreen extends StatelessWidget {
  const SupportScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      appBar: AppBar(
        leading: IconButton(
          onPressed: () => Navigator.maybePop(context),
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          icon: Icon(Icons.arrow_back, color: appColors.primaryAction),
        ),
        title: Text(
          context.tr('settings.help.title'),
          style: const TextStyle(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        centerTitle: true,
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 14),
              Text(
                context.tr('support.heading'),
                style: TextStyle(
                  color: appColors.primaryText,
                  fontSize: 28,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                context.tr('support.description'),
                style: TextStyle(color: appColors.secondaryText, fontSize: 14),
              ),
              const SizedBox(height: 28),
              _buildSupportOption(
                context,
                appColors: appColors,
                icon: Icons.question_answer_outlined,
                title: context.tr('support.faqs.title'),
                subtitle: context.tr('support.faqs.subtitle'),
                onTap: () {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(context.tr('support.faqComingSoon')),
                      backgroundColor: appColors.primaryAction,
                    ),
                  );
                },
              ),
              const SizedBox(height: 16),
              _buildSupportOption(
                context,
                appColors: appColors,
                icon: Icons.report_problem_outlined,
                title: context.tr('support.report.title'),
                subtitle: context.tr('support.report.subtitle'),
                onTap: () {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(
                      content: Text(context.tr('support.reportComingSoon')),
                      backgroundColor: appColors.primaryAction,
                    ),
                  );
                },
              ),
              const SizedBox(height: 32),
              Text(
                context.tr('support.quickAnswers'),
                style: TextStyle(
                  color: appColors.primaryText,
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 12),
              _buildFaqItem(
                appColors: appColors,
                question: context.tr('support.faq.track.question'),
                answer: context.tr('support.faq.track.answer'),
              ),
              const SizedBox(height: 12),
              _buildFaqItem(
                appColors: appColors,
                question: context.tr('support.faq.profile.question'),
                answer: context.tr('support.faq.profile.answer'),
              ),
              const SizedBox(height: 12),
              _buildFaqItem(
                appColors: appColors,
                question: context.tr('support.faq.payment.question'),
                answer: context.tr('support.faq.payment.answer'),
              ),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSupportOption(
    BuildContext context, {
    required AppSemanticColors appColors,
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          color: appColors.surface,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: appColors.outline),
        ),
        child: Row(
          children: [
            Container(
              width: 46,
              height: 46,
              decoration: BoxDecoration(
                color: appColors.surfaceVariant,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Icon(icon, color: appColors.accent, size: 24),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    subtitle,
                    style: TextStyle(
                      color: appColors.secondaryText,
                      fontSize: 13,
                    ),
                  ),
                ],
              ),
            ),
            Icon(Icons.arrow_forward_ios, color: appColors.accent, size: 18),
          ],
        ),
      ),
    );
  }

  Widget _buildFaqItem({
    required AppSemanticColors appColors,
    required String question,
    required String answer,
  }) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: appColors.outline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            question,
            style: TextStyle(
              color: appColors.primaryText,
              fontSize: 15,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            answer,
            style: TextStyle(color: appColors.secondaryText, fontSize: 13),
          ),
        ],
      ),
    );
  }
}
