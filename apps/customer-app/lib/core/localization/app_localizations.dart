import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

class AppLocalizations {
  final Locale locale;
  final Map<String, String> _strings;
  final Map<String, String>? _fallbackStrings;

  const AppLocalizations(this.locale, this._strings, [this._fallbackStrings]);

  static const supportedLocales = [
    Locale('en'),
    Locale('am'),
    Locale('om'),
    Locale('ti'),
  ];

  static const delegate = _AppLocalizationsDelegate();

  static AppLocalizations of(BuildContext context) {
    final localizations = Localizations.of<AppLocalizations>(
      context,
      AppLocalizations,
    );
    assert(localizations != null, 'AppLocalizations not found in context');
    return localizations!;
  }

  String t(String key) {
    final value = _strings[key];
    if (value != null && value.isNotEmpty) return value;
    final fallback = _fallbackStrings?[key];
    if (fallback != null && fallback.isNotEmpty) return fallback;
    return key;
  }

  static Future<AppLocalizations> load(Locale locale) async {
    final languageCode =
        supportedLocales.any(
          (supportedLocale) =>
              supportedLocale.languageCode == locale.languageCode,
        )
        ? locale.languageCode
        : 'en';

    Map<String, String> strings;
    try {
      final rawJson = await rootBundle.loadString(
        'assets/translations/$languageCode.json',
      );
      final decoded = jsonDecode(rawJson) as Map<String, dynamic>;
      strings = decoded.map(
        (key, value) => MapEntry(key, value.toString()),
      );
    } catch (e) {
      if (kDebugMode) {
        debugPrint('AppLocalizations: failed to load $languageCode.json: $e');
      }
      strings = const {};
    }

    Map<String, String>? fallbackStrings;
    if (languageCode != 'en') {
      try {
        final rawFallback = await rootBundle.loadString(
          'assets/translations/en.json',
        );
        final decodedFallback = jsonDecode(rawFallback) as Map<String, dynamic>;
        fallbackStrings = decodedFallback.map(
          (key, value) => MapEntry(key, value.toString()),
        );
      } catch (e) {
        if (kDebugMode) {
          debugPrint('AppLocalizations: failed to load en.json fallback: $e');
        }
        fallbackStrings = null;
      }
    }

    return AppLocalizations(Locale(languageCode), strings, fallbackStrings);
  }
}

extension AppLocalizationsX on BuildContext {
  AppLocalizations get l10n => AppLocalizations.of(this);
  String tr(String key) => AppLocalizations.of(this).t(key);
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  bool isSupported(Locale locale) {
    return AppLocalizations.supportedLocales.any(
      (supportedLocale) => supportedLocale.languageCode == locale.languageCode,
    );
  }

  @override
  Future<AppLocalizations> load(Locale locale) {
    return AppLocalizations.load(locale);
  }

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}
