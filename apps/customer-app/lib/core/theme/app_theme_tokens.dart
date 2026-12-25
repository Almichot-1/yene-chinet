import 'package:flutter/material.dart';

/// Semantic color tokens for mobile_customer.
///
/// Instead of referencing raw [BrandColors] in widgets, use these intent-based
/// tokens via the [AppSemanticColorsX] extension:
///
/// ```dart
/// color: context.appColors.primaryText,
/// ```
///
/// The tokens resolve to different raw colors depending on the active
/// [ThemeData] (light or dark), so all screens get dark-mode support for free.
@immutable
class AppSemanticColors extends ThemeExtension<AppSemanticColors> {
  /// Main scaffold / page background.
  final Color pageBackground;

  /// Card, bottom-sheet, and dialog background.
  final Color surface;

  /// Subtle inset surface — form field fills, inner containers.
  final Color surfaceVariant;

  /// Borders, dividers, and outlines.
  final Color outline;

  /// Primary text — headings, labels, high-emphasis content.
  final Color primaryText;

  /// Secondary / sub text — hints, meta-info, captions.
  final Color secondaryText;

  /// Orange accent — links, highlighted values, icon tints.
  final Color accent;

  /// Primary CTA button background.
  final Color primaryAction;

  /// Success / positive state color.
  final Color success;

  /// Error / destructive state color.
  final Color danger;

  /// Warning / caution state color.
  final Color warning;

  /// Selected / active item highlight surface.
  final Color selectedSurface;

  const AppSemanticColors({
    required this.pageBackground,
    required this.surface,
    required this.surfaceVariant,
    required this.outline,
    required this.primaryText,
    required this.secondaryText,
    required this.accent,
    required this.primaryAction,
    required this.success,
    required this.danger,
    required this.warning,
    required this.selectedSurface,
  });

  @override
  AppSemanticColors copyWith({
    Color? pageBackground,
    Color? surface,
    Color? surfaceVariant,
    Color? outline,
    Color? primaryText,
    Color? secondaryText,
    Color? accent,
    Color? primaryAction,
    Color? success,
    Color? danger,
    Color? warning,
    Color? selectedSurface,
  }) {
    return AppSemanticColors(
      pageBackground: pageBackground ?? this.pageBackground,
      surface: surface ?? this.surface,
      surfaceVariant: surfaceVariant ?? this.surfaceVariant,
      outline: outline ?? this.outline,
      primaryText: primaryText ?? this.primaryText,
      secondaryText: secondaryText ?? this.secondaryText,
      accent: accent ?? this.accent,
      primaryAction: primaryAction ?? this.primaryAction,
      success: success ?? this.success,
      danger: danger ?? this.danger,
      warning: warning ?? this.warning,
      selectedSurface: selectedSurface ?? this.selectedSurface,
    );
  }

  @override
  AppSemanticColors lerp(
    covariant ThemeExtension<AppSemanticColors>? other,
    double t,
  ) {
    if (other is! AppSemanticColors) return this;
    return AppSemanticColors(
      pageBackground: Color.lerp(pageBackground, other.pageBackground, t)!,
      surface: Color.lerp(surface, other.surface, t)!,
      surfaceVariant: Color.lerp(surfaceVariant, other.surfaceVariant, t)!,
      outline: Color.lerp(outline, other.outline, t)!,
      primaryText: Color.lerp(primaryText, other.primaryText, t)!,
      secondaryText: Color.lerp(secondaryText, other.secondaryText, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      primaryAction: Color.lerp(primaryAction, other.primaryAction, t)!,
      success: Color.lerp(success, other.success, t)!,
      danger: Color.lerp(danger, other.danger, t)!,
      warning: Color.lerp(warning, other.warning, t)!,
      selectedSurface: Color.lerp(selectedSurface, other.selectedSurface, t)!,
    );
  }
}

/// Convenience extension — use `context.appColors` anywhere in the widget tree.
extension AppSemanticColorsX on BuildContext {
  AppSemanticColors get appColors =>
      Theme.of(this).extension<AppSemanticColors>()!;
}
