import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../features/auth/providers/auth_provider.dart'
    show sharedPreferencesProvider;

class ThemeNotifier extends Notifier<bool> {
  @override
  bool build() {
    final prefs = ref.read(sharedPreferencesProvider);
    return prefs.getBool('dark_mode') ?? false;
  }

  Future<void> setDark(bool enabled) async {
    final prefs = ref.read(sharedPreferencesProvider);
    await prefs.setBool('dark_mode', enabled);
    state = enabled;
  }

  Future<void> toggle() async => setDark(!state);
}

final themeProvider = NotifierProvider<ThemeNotifier, bool>(ThemeNotifier.new);
