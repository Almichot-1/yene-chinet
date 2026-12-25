import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../providers/app_preferences_provider.dart';
import '../../../../core/app_routes.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../auth/providers/auth_provider.dart';

/// Maps language codes to short labels for the language row trailing.
const _languageLabels = {'en': 'EN', 'am': 'አማርኛ', 'ti': 'ትግርኛ', 'om': 'OM'};

/// Maps language codes to display names for the language selection sheet.
const _languageNames = {
  'en': 'English',
  'am': 'አማርኛ',
  'ti': 'ትግርኛ',
  'om': 'Afaan Oromo',
};

/// Supported language codes in display order.
const _languageCodes = ['en', 'am', 'ti', 'om'];

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final preferences = ref.watch(appPreferencesProvider);
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: SafeArea(
        top: false,
        child: CustomScrollView(
          slivers: [
            SliverToBoxAdapter(
              child: BrandedHeader(
                child: PageHeader(titleKey: 'settings_title'),
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
              sliver: SliverList(
                delegate: SliverChildListDelegate([
                  const SizedBox(height: 8),
                  _buildSectionCard(
                    context,
                    title: context.tr('settings_preferences_section'),
                    children: [
                      _PreferenceRow(
                        icon: preferences.themeMode == ThemeMode.dark
                            ? Icons.dark_mode_outlined
                            : Icons.light_mode_outlined,
                        title: context.tr('settings_dark_mode'),
                        subtitle: preferences.themeMode == ThemeMode.dark
                            ? context.tr('settings_dark_mode_enabled')
                            : context.tr('settings_dark_mode_disabled'),
                        trailing: Switch(
                          value: preferences.themeMode == ThemeMode.dark,
                          activeColor: colors.accent,
                          onChanged: (value) {
                            ref
                                .read(appPreferencesProvider.notifier)
                                .setThemeMode(
                                  value ? ThemeMode.dark : ThemeMode.light,
                                );
                          },
                        ),
                      ),
                      Divider(color: colors.outline),
                      _PreferenceRow(
                        icon: Icons.notifications_none_rounded,
                        title: context.tr('settings_notifications'),
                        subtitle: preferences.notificationsEnabled
                            ? context.tr('settings_notifications_enabled')
                            : context.tr('settings_notifications_disabled'),
                        trailing: Switch(
                          value: preferences.notificationsEnabled,
                          activeColor: colors.accent,
                          onChanged: (value) {
                            ref
                                .read(appPreferencesProvider.notifier)
                                .setNotificationsEnabled(value);
                            if (value) {
                              ref
                                  .read(authProvider.notifier)
                                  .registerFcmToken();
                            } else {
                              ref
                                  .read(authProvider.notifier)
                                  .unregisterFcmToken();
                            }
                          },
                        ),
                      ),
                      Divider(color: colors.outline),
                      _PreferenceRow(
                        icon: Icons.language_outlined,
                        title: context.tr('settings_language'),
                        subtitle:
                            _languageNames[preferences.languageCode] ??
                            'English',
                        trailing: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              _languageLabels[preferences.languageCode] ?? 'EN',
                              style: TextStyle(
                                color: colors.primaryAction,
                                fontWeight: FontWeight.w600,
                                fontSize: 14,
                              ),
                            ),
                            const SizedBox(width: 4),
                            Icon(
                              Icons.chevron_right_rounded,
                              color: colors.secondaryText,
                              size: 22,
                            ),
                          ],
                        ),
                        onTap: () => _showLanguageSheet(
                          context,
                          ref,
                          preferences.languageCode,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  _buildSectionCard(
                    context,
                    title: context.tr('settings_support_section'),
                    children: [
                      _ActionRow(
                        icon: Icons.help_center_outlined,
                        title: context.tr('settings_help_center'),
                        subtitle: context.tr('settings_help_center_subtitle'),
                        onTap: () =>
                            Navigator.pushNamed(context, AppRoutes.helpCenter),
                      ),
                      Divider(color: colors.outline),
                      _ActionRow(
                        icon: Icons.support_agent_rounded,
                        title: context.tr('settings_support_contact'),
                        subtitle: context.tr(
                          'settings_support_contact_subtitle',
                        ),
                        onTap: () =>
                            Navigator.pushNamed(context, AppRoutes.support),
                      ),
                      Divider(color: colors.outline),
                      _ActionRow(
                        icon: Icons.report_problem_outlined,
                        title: context.tr('settings_open_dispute'),
                        subtitle: context.tr('settings_open_dispute_subtitle'),
                        onTap: () =>
                            Navigator.pushNamed(context, AppRoutes.dispute),
                      ),
                      Divider(color: colors.outline),
                      _ActionRow(
                        icon: Icons.gavel_rounded,
                        title: context.tr('settings_terms_privacy'),
                        subtitle: context.tr('settings_terms_privacy_subtitle'),
                        onTap: () => Navigator.pushNamed(
                          context,
                          AppRoutes.termsAndPrivacy,
                        ),
                      ),
                    ],
                  ),
                ]),
              ),
            ),
            SliverFillRemaining(
              hasScrollBody: false,
              child: Align(
                alignment: Alignment.bottomCenter,
                child: Padding(
                  padding: const EdgeInsets.only(bottom: 24.0),
                  child: Text(
                    'v1.0.0',
                    style: TextStyle(
                      color: colors.secondaryText.withAlpha(153),
                      fontSize: 12,
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showLanguageSheet(
    BuildContext context,
    WidgetRef ref,
    String currentCode,
  ) {
    final colors = context.appColors;

    showModalBottomSheet(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (sheetContext) {
        return Padding(
          padding: const EdgeInsets.only(top: 20, bottom: 32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                context.tr('settings_select_language'),
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 18,
                  color: colors.primaryText,
                ),
              ),
              const SizedBox(height: 12),
              const Divider(height: 1),
              ..._languageCodes.map((code) {
                final isSelected = code == currentCode;
                return ListTile(
                  leading: Icon(
                    isSelected
                        ? Icons.radio_button_checked
                        : Icons.radio_button_unchecked,
                    color: isSelected
                        ? colors.primaryAction
                        : colors.secondaryText,
                  ),
                  title: Text(
                    _languageNames[code] ?? code,
                    style: TextStyle(
                      fontWeight: isSelected
                          ? FontWeight.w700
                          : FontWeight.w400,
                      color: colors.primaryText,
                    ),
                  ),
                  trailing: isSelected
                      ? Icon(Icons.check, color: colors.primaryAction)
                      : null,
                  onTap: () {
                    ref
                        .read(appPreferencesProvider.notifier)
                        .setLanguageCode(code);
                    Navigator.pop(sheetContext);
                  },
                );
              }),
            ],
          ),
        );
      },
    );
  }
}

// ── PRIVATE WIDGETS & FUNCTIONS ──

Widget _buildSectionCard(
  BuildContext context, {
  required String title,
  required List<Widget> children,
}) {
  return Container(
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      color: context.appColors.surface,
      borderRadius: BorderRadius.circular(24),
      boxShadow: const [
        BoxShadow(
          color: Color.fromRGBO(0, 0, 0, 0.05),
          blurRadius: 18,
          offset: Offset(0, 10),
        ),
      ],
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          title,
          style: TextStyle(
            color: context.appColors.primaryText,
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 14),
        ...children,
      ],
    ),
  );
}

class _ActionRow extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  const _ActionRow({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
          color: colors.surfaceVariant,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Icon(icon, color: colors.accent),
      ),
      title: Text(
        title,
        style: TextStyle(
          color: colors.primaryText,
          fontWeight: FontWeight.w700,
        ),
      ),
      subtitle: Text(subtitle, style: TextStyle(color: colors.secondaryText)),
      trailing: Icon(Icons.chevron_right_rounded, color: colors.secondaryText),
      onTap: onTap,
    );
  }
}

class _PreferenceRow extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final Widget trailing;
  final VoidCallback? onTap;

  const _PreferenceRow({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.trailing,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
          color: colors.surfaceVariant,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Icon(icon, color: colors.accent),
      ),
      title: Text(
        title,
        style: TextStyle(
          color: colors.primaryText,
          fontWeight: FontWeight.w700,
        ),
      ),
      subtitle: Text(subtitle, style: TextStyle(color: colors.secondaryText)),
      trailing: trailing,
      onTap: onTap,
    );
  }
}
