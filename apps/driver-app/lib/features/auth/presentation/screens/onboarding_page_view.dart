import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:smooth_page_indicator/smooth_page_indicator.dart';

import '../../providers/onboarding_controller.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/app_shadows.dart';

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
        curve: Curves.easeIn,
      );
    } else {
      _finishOnboarding();
    }
  }

  void _onSkip() {
    _finishOnboarding();
  }

  void _finishOnboarding() {
    ref.read(onboardingProvider.notifier).completeOnboarding();
    Navigator.pushReplacementNamed(context, '/login');
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Stack(
        children: [
          PageView.builder(
            controller: _pageController,
            onPageChanged: (index) {
              setState(() {
                _currentIndex = index;
              });
            },
            itemCount: _onboardingData.length,
            itemBuilder: (context, index) {
              return GifBackgroundPage(
                imagePath: _onboardingData[index]['image']!,
              );
            },
          ),

          // Skip Button
          Positioned(
            top: 50,
            right: 20,
            child: _currentIndex != _onboardingData.length - 1
                ? TextButton(
                    onPressed: _onSkip,
                    child: Text(
                      'Skip',
                      style: TextStyle(
                        color: colors.danger,
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  )
                : const SizedBox.shrink(),
          ),

          // Bottom Controls (responsive)
          Positioned(
            bottom: 40,
            left: 24,
            right: 24,
            child: LayoutBuilder(
              builder: (context, constraints) {
                final maxW = constraints.maxWidth;
                final double btnSize = maxW < 160 ? 40.0 : 56.0;

                return Row(
                  children: [
                    InkWell(
                      onTap: _currentIndex > 0
                          ? () {
                              _pageController.previousPage(
                                duration: const Duration(milliseconds: 300),
                                curve: Curves.easeInOut,
                              );
                            }
                          : null,
                      borderRadius: BorderRadius.circular(28),
                      child: Container(
                        width: btnSize,
                        height: btnSize,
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
                          color: _currentIndex > 0
                              ? Colors.white
                              : Colors.white38,
                          size: btnSize * 0.5,
                        ),
                      ),
                    ),

                    const SizedBox(width: 12),

                    // Indicator + next button area
                    Expanded(
                      child: Row(
                        mainAxisSize: MainAxisSize.max,
                        crossAxisAlignment: CrossAxisAlignment.center,
                        children: [
                          Expanded(
                            child: Center(
                              child: SmoothPageIndicator(
                                controller: _pageController,
                                count: _onboardingData.length,
                                effect: const ExpandingDotsEffect(
                                  activeDotColor: Color(0xFF0F172A),
                                  dotColor: Color(0x660F172A),
                                  dotHeight: 8,
                                  dotWidth: 8,
                                  expansionFactor: 3,
                                ),
                              ),
                            ),
                          ),

                          const SizedBox(width: 12),

                          InkWell(
                            onTap: _onNext,
                            borderRadius: BorderRadius.circular(32),
                            child: Container(
                              width: btnSize,
                              height: btnSize,
                              decoration: BoxDecoration(
                                color: const Color(0xFF0F172A),
                                shape: BoxShape.circle,
                                boxShadow: AppShadows.medium,
                              ),
                              child: Icon(
                                _currentIndex == _onboardingData.length - 1
                                    ? Icons.check
                                    : Icons.arrow_forward,
                                color: Colors.white,
                                size: btnSize * 0.5,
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
    return Stack(
      fit: StackFit.expand,
      children: [
        Image.asset(
          imagePath,
          fit: BoxFit.cover,
          errorBuilder: (context, error, stackTrace) {
            return Container(color: Colors.black);
          },
        ),
      ],
    );
  }
}
