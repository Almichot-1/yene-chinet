import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'auth_provider.dart';

final onboardingProvider = NotifierProvider<OnboardingController, bool>(
  OnboardingController.new,
);

class OnboardingController extends Notifier<bool> {
  @override
  bool build() {
    final prefs = ref.read(sharedPreferencesProvider);
    return prefs.getBool('onboarding_completed') ?? false;
  }

  void completeOnboarding() {
    state = true;
    ref.read(sharedPreferencesProvider).setBool('onboarding_completed', true);
  }

  void resetOnboarding() {
    state = false;
    ref.read(sharedPreferencesProvider).setBool('onboarding_completed', false);
  }
}
