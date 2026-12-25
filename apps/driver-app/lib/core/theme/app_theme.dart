import 'package:flutter/material.dart';

import 'app_theme_tokens.dart';
import 'brand_colors.dart';

/// Defines the light and dark [ThemeData] for the mobile_driver app.
///
/// Raw color values must never appear here — always reference [BrandColors].
/// Widget-level colors must never be hardcoded — always use [AppSemanticColors]
/// via `context.appColors`.
class AppTheme {
  AppTheme._();

  // ── Shared constants ────────────────────────────────────────────────────────
  static const _borderRadius = BorderRadius.all(Radius.circular(12));
  static const _buttonShape = RoundedRectangleBorder(
    borderRadius: BorderRadius.all(Radius.circular(12)),
  );

  // ── Light Theme ─────────────────────────────────────────────────────────────
  static ThemeData get lightTheme {
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      scaffoldBackgroundColor: BrandColors.lightBackground,
      cardColor: BrandColors.surface,
      dividerColor: BrandColors.outline,
      colorScheme: const ColorScheme.light(
        primary: BrandColors.darkBlue,
        secondary: BrandColors.brightRed,
        tertiary: BrandColors.orange,
        surface: BrandColors.lightBackground,
        onPrimary: Colors.white,
        onSecondary: Colors.white,
        onSurface: BrandColors.teal,
      ),
      extensions: const [
        AppSemanticColors(
          pageBackground: BrandColors.lightBackground,
          surface: BrandColors.surface,
          surfaceVariant: BrandColors.surfaceVariant,
          outline: BrandColors.outline,
          primaryText: BrandColors.teal,
          secondaryText: BrandColors.slateGray,
          accent: BrandColors.orange,
          primaryAction: BrandColors.darkBlue,
          success: BrandColors.green,
          danger: BrandColors.brightRed,
          selectedSurface: BrandColors.selectedSurface,
        ),
      ],
      appBarTheme: const AppBarTheme(
        backgroundColor: BrandColors.darkBlue,
        foregroundColor: Colors.white,
        elevation: 8,
        scrolledUnderElevation: 0,
        surfaceTintColor: Colors.transparent,
        shadowColor: Colors.transparent,
        centerTitle: true,
        iconTheme: IconThemeData(color: Colors.white),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: BrandColors.darkBlue,
          foregroundColor: Colors.white,
          minimumSize: const Size(double.infinity, 50),
          shape: _buttonShape,
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: BrandColors.darkBlue,
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500),
        ),
      ),
      floatingActionButtonTheme: const FloatingActionButtonThemeData(
        backgroundColor: BrandColors.brightRed,
        foregroundColor: Colors.white,
      ),
      iconTheme: const IconThemeData(color: BrandColors.darkBlue),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: BrandColors.surface,
        border: OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide.none,
        ),
        focusedBorder: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide(color: BrandColors.darkBlue, width: 2),
        ),
        errorBorder: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide(color: BrandColors.brightRed, width: 1.5),
        ),
        focusedErrorBorder: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide(color: BrandColors.brightRed, width: 2),
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: BrandColors.surface,
      ),
      dialogTheme: const DialogThemeData(backgroundColor: BrandColors.surface),
    );
  }

  // ── Dark Theme ──────────────────────────────────────────────────────────────
  static ThemeData get darkTheme {
    return ThemeData.dark().copyWith(
      scaffoldBackgroundColor: BrandColors.darkBackground,
      cardColor: BrandColors.darkSurface,
      dividerColor: BrandColors.darkOutline,
      colorScheme: const ColorScheme.dark(
        primary: BrandColors.orange,
        secondary: BrandColors.brightRed,
        tertiary: BrandColors.darkBlue,
        surface: BrandColors.darkSurface,
        onPrimary: Colors.white,
        onSecondary: Colors.white,
        onSurface: Colors.white,
      ),
      extensions: const [
        AppSemanticColors(
          pageBackground: BrandColors.darkBackground,
          surface: BrandColors.darkSurface,
          surfaceVariant: BrandColors.darkSurfaceVariant,
          outline: BrandColors.darkOutline,
          primaryText: Colors.white,
          secondaryText: BrandColors.coolGray,
          accent: BrandColors.orange,
          primaryAction: BrandColors.orange,
          success: BrandColors.green,
          danger: BrandColors.brightRed,
          selectedSurface: BrandColors.darkSelectedSurface,
        ),
      ],
      appBarTheme: const AppBarTheme(
        backgroundColor: BrandColors.darkBlue,
        foregroundColor: Colors.white,
        elevation: 8,
        surfaceTintColor: Colors.transparent,
        shadowColor: Colors.transparent,
        centerTitle: true,
        iconTheme: IconThemeData(color: BrandColors.orange),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: BrandColors.green,
          foregroundColor: Colors.white,
          minimumSize: const Size(double.infinity, 50),
          shape: _buttonShape,
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: BrandColors.orange,
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500),
        ),
      ),
      floatingActionButtonTheme: const FloatingActionButtonThemeData(
        backgroundColor: BrandColors.brightRed,
        foregroundColor: Colors.white,
      ),
      iconTheme: const IconThemeData(color: BrandColors.orange),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: BrandColors.darkSurfaceVariant,
        border: OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: const BorderSide(color: BrandColors.darkOutline),
        ),
        focusedBorder: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide(color: BrandColors.orange, width: 2),
        ),
        errorBorder: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide(color: BrandColors.brightRed, width: 1.5),
        ),
        focusedErrorBorder: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide(color: BrandColors.brightRed, width: 2),
        ),
        hintStyle: const TextStyle(color: BrandColors.coolGray),
        labelStyle: const TextStyle(color: BrandColors.coolGray),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 16,
        ),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: BrandColors.darkSurface,
      ),
      dialogTheme: const DialogThemeData(
        backgroundColor: BrandColors.darkSurface,
      ),
    );
  }
}
