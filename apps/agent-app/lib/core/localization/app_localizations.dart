import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// JSON-backed translations (same approach as the driver app).
class AppLocalizations {
  final Locale locale;
  final Map<String, String> _strings;

  const AppLocalizations(this.locale, this._strings);

  static const supportedLocales = [Locale('en'), Locale('am'), Locale('om'), Locale('ti')];

  static const delegate = _AppLocalizationsDelegate();

  static AppLocalizations of(BuildContext context) {
    final localizations = Localizations.of<AppLocalizations>(context, AppLocalizations);
    assert(localizations != null, 'AppLocalizations not found in context');
    return localizations!;
  }

  String t(String key) => _strings[key] ?? key;

  static Future<AppLocalizations> load(Locale locale) async {
    final code = supportedLocales.any((l) => l.languageCode == locale.languageCode)
        ? locale.languageCode
        : 'en';
    final english = await _read('en');
    final strings = code == 'en' ? english : {...english, ...await _read(code)};
    return AppLocalizations(Locale(code), strings);
  }

  static Future<Map<String, String>> _read(String code) async {
    try {
      final raw = await rootBundle.loadString('assets/translations/$code.json');
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      return decoded.map((k, v) => MapEntry(k, v.toString()));
    } catch (_) {
      return <String, String>{};
    }
  }
}

extension AppLocalizationsX on BuildContext {
  String tr(String key) => AppLocalizations.of(this).t(key);
}

class _AppLocalizationsDelegate extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  bool isSupported(Locale locale) =>
      AppLocalizations.supportedLocales.any((l) => l.languageCode == locale.languageCode);

  @override
  Future<AppLocalizations> load(Locale locale) => AppLocalizations.load(locale);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}
