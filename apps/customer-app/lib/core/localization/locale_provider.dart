import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/providers/auth_provider.dart'
    show sharedPreferencesProvider;
import 'app_localizations.dart';

class LocaleOption {
  final Locale locale;
  final String label;

  const LocaleOption({required this.locale, required this.label});
}

const localeOptions = [
  LocaleOption(locale: Locale('en'), label: 'English'),
  LocaleOption(locale: Locale('am'), label: 'አማርኛ'),
  LocaleOption(locale: Locale('om'), label: 'Afaan Oromoo'),
  LocaleOption(locale: Locale('ti'), label: 'ትግርኛ'),
];

class LocaleNotifier extends Notifier<Locale> {
  static const _storageKey = 'app_locale';

  @override
  Locale build() {
    final prefs = ref.read(sharedPreferencesProvider);
    final languageCode = prefs.getString(_storageKey);
    return _localeFromCode(languageCode);
  }

  Future<void> setLocale(Locale locale) async {
    final nextLocale = _localeFromCode(locale.languageCode);
    final prefs = ref.read(sharedPreferencesProvider);
    await prefs.setString(_storageKey, nextLocale.languageCode);
    state = nextLocale;
  }

  Locale _localeFromCode(String? languageCode) {
    return AppLocalizations.supportedLocales.firstWhere(
      (locale) => locale.languageCode == languageCode,
      orElse: () => const Locale('en'),
    );
  }
}

final localeProvider = NotifierProvider<LocaleNotifier, Locale>(
  LocaleNotifier.new,
);
