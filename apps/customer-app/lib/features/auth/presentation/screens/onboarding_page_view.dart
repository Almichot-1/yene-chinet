// Updated onboarding page view with single implementation
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:smooth_page_indicator/smooth_page_indicator.dart';

import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../providers/onboarding_controller.dart';

class OnboardingPageView extends ConsumerStatefulWidget {
  const OnboardingPageView({super.key});

  @override
  ConsumerState<OnboardingPageView> createState() => _OnboardingPageViewState();
}

class _OnboardingPageViewState extends ConsumerState<OnboardingPageView> {
  final PageController _pageController = PageController();
  int _currentIndex = 0;

  final List<Map<String, String>> _onboardingData = [
    {'image': 'assets/images/onboarding1.webp'},
    {'image': 'assets/images/onboarding2.webp'},
    {'image': 'assets/images/onboarding3.webp'},
  ];

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  void _onNext() {
    if (_currentIndex < _onboardingData.length - 1) {
      _pageController.nextPage(
        duration: const Duration(milliseconds: 300),
        curve: Curves.easeInOut,
      );
    } else {
      _finishOnboarding();
    }
  }

  void _onSkip() => _finishOnboarding();

  void _finishOnboarding() {
    ref.read(onboardingProvider.notifier).completeOnboarding();
    // If navigated here via route (Settings replay), pop back
    // If shown from AppStartGate (first install), no action needed — provider rebuild handles it
    if (Navigator.of(context).canPop()) {
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Stack(
        children: [
          PageView.builder(
            controller: _pageController,
            onPageChanged: (index) => setState(() => _currentIndex = index),
            itemCount: _onboardingData.length,
            itemBuilder: (context, index) =>
                GifBackgroundPage(imagePath: _onboardingData[index]['image']!),
          ),
          // Skip Button
          Positioned(
              top: 50,
              right: 20,
              child: TextButton(
                onPressed: _onSkip,
                child: Text(
                  context.tr('auth.onboarding.skip'),
                  style: const TextStyle(
                    color: Colors.red,
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
          // Bottom Controls
          Positioned(
            bottom: 40,
            left: 24,
            right: 24,
            child: LayoutBuilder(
              builder: (context, constraints) {
                final isCompact = constraints.maxWidth < 220;
                final buttonSize = isCompact ? 34.0 : 56.0;
                final dotSize = isCompact ? 6.0 : 8.0;
                final gap = isCompact ? 6.0 : 12.0;
                return Row(
                  children: [
                    Semantics(
                      button: true,
                      enabled: _currentIndex > 0,
                      label: MaterialLocalizations.of(context).backButtonTooltip,
                      child: InkWell(
                        onTap: _currentIndex > 0
                            ? () => _pageController.previousPage(
                                duration: const Duration(milliseconds: 300),
                                curve: Curves.easeInOut,
                              )
                            : null,
                        borderRadius: BorderRadius.circular(28),
                        child: Container(
                          width: buttonSize,
                          height: buttonSize,
                          decoration: BoxDecoration(
                            color: _currentIndex > 0
                                ? const Color(0xFF0F172A)
                                : Colors.white.withValues(alpha: 0.12),
                            shape: BoxShape.circle,
                            border: Border.all(
                              color: _currentIndex > 0
                                  ? const Color(0xFF0F172A)
                                  : Colors.white.withValues(alpha: 0.35),
                            ),
                          ),
                          child: Icon(
                            Icons.arrow_back,
                            size: buttonSize * 0.5,
                            color: _currentIndex > 0
                                ? Colors.white
                                : Colors.white38,
                          ),
                        ),
                      ),
                    ),
                    SizedBox(width: gap),
                    Expanded(
                      child: Row(
                        children: [
                          Expanded(
                            child: Center(
                              child: SmoothPageIndicator(
                                controller: _pageController,
                                count: _onboardingData.length,
                                effect: ExpandingDotsEffect(
                                  activeDotColor: const Color(0xFF0F172A),
                                  dotColor: const Color(0x660F172A),
                                  dotHeight: dotSize,
                                  dotWidth: dotSize,
                                  expansionFactor: isCompact ? 2.0 : 3.0,
                                ),
                              ),
                            ),
                          ),
                          SizedBox(width: gap),
                          InkWell(
                            onTap: _onNext,
                            borderRadius: BorderRadius.circular(32),
                            child: Container(
                              width: buttonSize,
                              height: buttonSize,
                              decoration: BoxDecoration(
                                color: const Color(0xFF0F172A),
                                shape: BoxShape.circle,
                                boxShadow: [
                                  BoxShadow(
                                    color: Colors.black.withValues(alpha: 0.25),
                                    blurRadius: 12,
                                    offset: const Offset(0, 4),
                                  ),
                                ],
                              ),
                              child: Icon(
                                _currentIndex == _onboardingData.length - 1
                                    ? Icons.check
                                    : Icons.arrow_forward,
                                size: buttonSize * 0.5,
                                color: Colors.white,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

class GifBackgroundPage extends StatelessWidget {
  final String imagePath;
  const GifBackgroundPage({super.key, required this.imagePath});

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;
    return Stack(
      fit: StackFit.expand,
      children: [
        Image.asset(
          imagePath,
          fit: BoxFit.cover,
          errorBuilder: (context, error, stackTrace) =>
              Container(color: appColors.primaryAction),
        ),
      ],
    );
  }
}
