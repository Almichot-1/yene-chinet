import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../../../core/providers.dart';

final appPreferencesProvider =
    NotifierProvider<AppPreferencesNotifier, AppPreferencesState>(
      AppPreferencesNotifier.new,
    );

class AppPreferencesState {
  final ThemeMode themeMode;
  final bool notificationsEnabled;
  final String languageCode;

  const AppPreferencesState({
    required this.themeMode,
    required this.notificationsEnabled,
    this.languageCode = 'en',
  });

  factory AppPreferencesState.initial() {
    return const AppPreferencesState(
      themeMode: ThemeMode.light,
      notificationsEnabled: true,
      languageCode: 'en',
    );
  }

  AppPreferencesState copyWith({
    ThemeMode? themeMode,
    bool? notificationsEnabled,
    String? languageCode,
  }) {
    return AppPreferencesState(
      themeMode: themeMode ?? this.themeMode,
      notificationsEnabled: notificationsEnabled ?? this.notificationsEnabled,
      languageCode: languageCode ?? this.languageCode,
    );
  }
}

class AppPreferencesNotifier extends Notifier<AppPreferencesState> {
  static const String _themeKey = 'driver_theme_mode';
  static const String _notificationsKey = 'driver_notifications_enabled';
  static const String _languageKey = 'driver_language_code';

  @override
  AppPreferencesState build() {
    final prefs = ref.read(sharedPreferencesProvider);
    final isDark = prefs.getBool(_themeKey) ?? false;
    final notificationsEnabled = prefs.getBool(_notificationsKey) ?? true;
    final language = prefs.getString(_languageKey) ?? 'en';

    return AppPreferencesState(
      themeMode: isDark ? ThemeMode.dark : ThemeMode.light,
      notificationsEnabled: notificationsEnabled,
      languageCode: language,
    );
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    final prefs = ref.read(sharedPreferencesProvider);
    await prefs.setBool(_themeKey, mode == ThemeMode.dark);
    state = state.copyWith(themeMode: mode);
  }

  Future<void> setNotificationsEnabled(bool enabled) async {
    final prefs = ref.read(sharedPreferencesProvider);
    await prefs.setBool(_notificationsKey, enabled);
    state = state.copyWith(notificationsEnabled: enabled);
  }

  Future<void> setLanguageCode(String code) async {
    final prefs = ref.read(sharedPreferencesProvider);
    await prefs.setString(_languageKey, code);
    state = state.copyWith(languageCode: code);

    // Sync preference to backend (fire-and-forget)
    try {
      final api = ref.read(apiClientProvider);
      // Driver language lives in Supply (PATCH /drivers/me).
      await api.patch('/drivers/me', data: {'preferredLanguage': code});
    } catch (e) {
      if (kDebugMode) debugPrint('Failed to sync language code to backend: $e');
    }
  }

  Future<void> reset() async {
    final prefs = ref.read(sharedPreferencesProvider);
    await prefs.remove(_themeKey);
    await prefs.remove(_notificationsKey);
    await prefs.remove(_languageKey);
    state = AppPreferencesState.initial();
  }
}
