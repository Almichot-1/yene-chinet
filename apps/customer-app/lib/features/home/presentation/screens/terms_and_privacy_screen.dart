import 'package:flutter/material.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/app_theme.dart';
import '../../../../core/localization/app_localizations.dart';

class TermsAndPrivacyScreen extends StatelessWidget {
  const TermsAndPrivacyScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Theme(
      data: AppTheme.lightTheme,
      child: Builder(
        builder: (context) {
          final appColors = context.appColors;

          return Scaffold(
            backgroundColor: appColors.pageBackground,
      appBar: AppBar(
        title: Text(
          context.tr('settings.terms.title'),
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Text(
            context.tr('settings.terms.title'),
            style: TextStyle(
              color: appColors.primaryText,
              fontSize: 28,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: 12),
          Text(
            context.tr('settings.terms.subtitle'),
            style: TextStyle(color: appColors.secondaryText, fontSize: 14),
          ),
          const SizedBox(height: 24),
          _PolicyCard(
            icon: Icons.verified_outlined,
            title: context.tr('settings.terms.account.title'),
            text: context.tr('settings.terms.account.desc'),
          ),
          const SizedBox(height: 16),
          _PolicyCard(
            icon: Icons.local_shipping_outlined,
            title: context.tr('settings.terms.service.title'),
            text: context.tr('settings.terms.service.desc'),
          ),
          const SizedBox(height: 16),
          _PolicyCard(
            icon: Icons.lock_outline,
            title: context.tr('settings.terms.privacy.title'),
            text: context.tr('settings.terms.privacy.desc'),
          ),
          const SizedBox(height: 16),
          _PolicyCard(
            icon: Icons.help_outline,
            title: context.tr('settings.terms.support.title'),
            text: context.tr('settings.terms.support.desc'),
          ),
        ],
      ),
    );
        },
      ),
    );
  }
}

class _PolicyCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String text;

  const _PolicyCard({
    required this.icon,
    required this.title,
    required this.text,
  });

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(20),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.05),
            blurRadius: 18,
            offset: Offset(0, 10),
          ),
        ],
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 46,
            height: 46,
            decoration: BoxDecoration(
              color: appColors.surfaceVariant,
              borderRadius: BorderRadius.circular(16),
            ),
            child: Icon(icon, color: appColors.accent),
          ),
          const SizedBox(width: 14),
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
                const SizedBox(height: 6),
                Text(
                  text,
                  style: TextStyle(
                    color: appColors.secondaryText,
                    fontSize: 13,
                    height: 1.45,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

