import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/safe_tr.dart';
import '../../../../core/localization/locale_provider.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/theme_provider.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../profile/data/profile_repository.dart';
import '../../../profile/providers/profile_provider.dart';

class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen> {
  bool _notificationsEnabled = true;

  @override
  void initState() {
    super.initState();
    _loadNotificationPreference();
  }

  Future<void> _loadNotificationPreference() async {
    final prefs = ref.read(sharedPreferencesProvider);
    final saved = prefs.getBool('customer_notifications_enabled');
    if (saved != null && mounted) {
      setState(() => _notificationsEnabled = saved);
      return;
    }
    try {
      // Seed from the server profile (source of truth) when no local value yet.
      final user = await ref.read(profileProvider.future);
      if (user != null && mounted) {
        final enabled = user.notificationsEnabled;
        setState(() => _notificationsEnabled = enabled);
        await prefs.setBool('customer_notifications_enabled', enabled);
      }
    } catch (_) {
      // Keep the default; non-critical.
    }
  }

  Future<void> _showLanguagePicker() async {
    final appColors = context.appColors;
    final currentLocale = ref.read(localeProvider);
    final locale = await showModalBottomSheet<Locale>(
      context: context,
      backgroundColor: appColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) {
        return SafeArea(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: 12),
              Text(
                context.tr('settings.language.select'),
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w700,
                  color: appColors.primaryText,
                ),
              ),
              const SizedBox(height: 8),
              ...localeOptions.map(
                (option) => ListTile(
                  leading: Icon(Icons.language, color: appColors.accent),
                  title: Text(
                    option.label,
                    style: TextStyle(color: appColors.primaryText),
                  ),
                  trailing:
                      currentLocale.languageCode == option.locale.languageCode
                      ? Icon(Icons.check, color: appColors.accent)
                      : null,
                  onTap: () => Navigator.pop(context, option.locale),
                ),
              ),
              const SizedBox(height: 10),
            ],
          ),
        );
      },
    );

    if (locale != null && mounted) {
      await ref.read(localeProvider.notifier).setLocale(locale);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = ref.watch(themeProvider);
    final locale = ref.watch(localeProvider);
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      appBar: AppBar(
        leading: IconButton(
          onPressed: () => Navigator.maybePop(context),
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          icon: Icon(Icons.arrow_back, color: appColors.accent),
        ),
        title: Text(
          context.tr('settings.title'),
          style: const TextStyle(
            color: Colors.white,
            fontSize: 20,
            fontWeight: FontWeight.w800,
          ),
        ),
        centerTitle: false,
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const SizedBox(height: 8),
              const SizedBox(height: 28),
              // Account section removed as per request: 'Edit Profile' tile omitted
              const SizedBox(height: 18),
              _buildSectionCard(
                title: context.tr('settings.notifications.section'),
                children: [
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    activeThumbColor: appColors.accent,
                    title: Text(
                      context.tr('settings.notifications.title'),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    subtitle: Text(
                      context.tr('settings.notifications.subtitle'),
                      style: TextStyle(color: appColors.secondaryText),
                    ),
                    value: _notificationsEnabled,
                    onChanged: (value) async {
                      final messenger = ScaffoldMessenger.of(context);
                      final previous = _notificationsEnabled;
                      setState(() => _notificationsEnabled = value);
                      final prefs = ref.read(sharedPreferencesProvider);
                      await prefs.setBool('customer_notifications_enabled', value);

                      final accessToken = ref.read(tokenStorageProvider).accessToken;
                      if (accessToken != null) {
                        final repository = ref.read(profileRepositoryProvider);
                        final result = await repository.updateNotificationsEnabled(
                          accessToken: accessToken,
                          enabled: value,
                        );
                        if (!result.success && mounted) {
                          setState(() => _notificationsEnabled = previous);
                          final message = result.message != null
                              ? safeTr(context, result.message)
                              : context.tr('error.generic');
                          await prefs.setBool('customer_notifications_enabled', previous);
                          messenger.showSnackBar(
                            SnackBar(
                              content: Text(message),
                              backgroundColor: appColors.danger,
                            ),
                          );
                        }
                      }
                    },
                  ),
                ],
              ),
              const SizedBox(height: 18),
              _buildSectionCard(
                title: context.tr('settings.preferences.section'),
                children: [
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    activeThumbColor: appColors.accent,
                    title: Text(
                      context.tr('settings.darkMode.title'),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    subtitle: Text(
                      context.tr('settings.darkMode.subtitle'),
                      style: TextStyle(color: appColors.secondaryText),
                    ),
                    value: isDark,
                    onChanged: (value) async {
                      await ref.read(themeProvider.notifier).setDark(value);
                      setState(() {});
                    },
                  ),
                  Divider(color: appColors.outline),
                  _buildAccountTile(
                    icon: Icons.language,
                    title: context.tr('settings.language.title'),
                    subtitle: _languageLabel(context, locale),
                    onTap: _showLanguagePicker,
                  ),
                  Divider(color: appColors.outline),
                  _buildAccountTile(
                    icon: Icons.touch_app,
                    title: context.tr('settings.howItWorks'),
                    subtitle: context.tr('settings.howItWorksSubtitle'),
                    onTap: () {
                      Navigator.pushNamed(context, '/onboarding');
                    },
                  ),
                  Divider(color: appColors.outline),
                  _buildAccountTile(
                    icon: Icons.article_outlined,
                    title: context.tr('settings.terms.title'),
                    subtitle: context.tr('settings.terms.subtitle'),
                    onTap: () {
                      Navigator.pushNamed(context, '/terms_policy');
                    },
                  ),
                ],
              ),
              const SizedBox(height: 18),
              _buildSectionCard(
                title: context.tr('settings.support.section'),
                children: [
                  _buildAccountTile(
                    icon: Icons.help_outline,
                    title: context.tr('settings.help.title'),
                    subtitle: context.tr('settings.help.subtitle'),
                    onTap: () {
                      Navigator.pushNamed(context, '/support');
                    },
                  ),
                  Divider(color: appColors.outline),
                  _buildAccountTile(
                    icon: Icons.email_outlined,
                    title: context.tr('settings.contact.title'),
                    subtitle: context.tr('settings.contact.subtitle'),
                    onTap: () {
                      Navigator.pushNamed(context, '/contact_support');
                    },
                  ),
                  Divider(color: appColors.outline),
                  _buildAccountTile(
                    icon: Icons.report_problem_outlined,
                    title: context.tr('settings.dispute.title'),
                    subtitle: context.tr('settings.dispute.subtitle'),
                    onTap: () => Navigator.pushNamed(context, '/dispute'),
                  ),
                ],
              ),
              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSectionCard({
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

  Widget _buildAccountTile({
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
  }) {
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: Container(
        width: 48,
        height: 48,
        decoration: BoxDecoration(
          color: context.appColors.surfaceVariant,
          borderRadius: BorderRadius.circular(16),
        ),
        child: Icon(icon, color: context.appColors.accent),
      ),
      title: Text(
        title,
        style: TextStyle(
          color: context.appColors.primaryText,
          fontWeight: FontWeight.w700,
        ),
      ),
      subtitle: Text(
        subtitle,
        style: TextStyle(color: context.appColors.secondaryText),
      ),
      trailing: Icon(Icons.chevron_right, color: context.appColors.accent),
      onTap: onTap,
    );
  }

  String _languageLabel(BuildContext context, Locale locale) {
    final option = localeOptions.firstWhere(
      (option) => option.locale.languageCode == locale.languageCode,
      orElse: () => localeOptions.first,
    );
    return option.label;
  }
}
