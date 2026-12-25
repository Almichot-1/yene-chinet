import 'package:flutter/material.dart';

import 'brand_colors.dart';
import 'app_theme_tokens.dart';

class AppTheme {
  AppTheme._();

  static const Color primaryColor = BrandColors.darkBlue;
  static const Color secondaryColor = BrandColors.brightRed;
  static const Color tertiaryColor = BrandColors.orange;
  static const Color primaryLight = Color(0xFF5D7897);
  static const Color primaryDark = BrandColors.teal;
  static const Color backgroundColor = BrandColors.lightBackground;

  static const _borderRadius = BorderRadius.all(Radius.circular(12));
  static const _buttonShape = RoundedRectangleBorder(
    borderRadius: BorderRadius.all(Radius.circular(12)),
  );

  static ThemeData get lightTheme {
    return ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      primaryColor: primaryColor,
      scaffoldBackgroundColor: backgroundColor,
      canvasColor: backgroundColor,
      cardColor: BrandColors.surface,
      dividerColor: BrandColors.outline,
      colorScheme: const ColorScheme.light(
        primary: primaryColor,
        secondary: secondaryColor,
        tertiary: tertiaryColor,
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
          warning: BrandColors.warning,
          selectedSurface: BrandColors.selectedSurface,
        ),
      ],
      appBarTheme: AppBarTheme(
        backgroundColor: BrandColors.darkBlue,
        foregroundColor: Colors.white,
        elevation: 8,
        shadowColor: Colors.black.withValues(alpha: 0.12),
        centerTitle: true,
        iconTheme: const IconThemeData(color: BrandColors.orange),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: primaryColor,
          foregroundColor: Colors.white,
          minimumSize: const Size(double.infinity, 50),
          shape: _buttonShape,
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: primaryColor,
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w500),
        ),
      ),
      iconTheme: const IconThemeData(color: primaryColor),
      textTheme: const TextTheme(
        titleLarge: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
        bodyMedium: TextStyle(color: Color(0xFF888888)),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: BrandColors.surface,
        border: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide.none,
        ),
        enabledBorder: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide.none,
        ),
        focusedBorder: const OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide(color: primaryColor, width: 2),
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
      snackBarTheme: const SnackBarThemeData(
        backgroundColor: BrandColors.darkBlue,
        contentTextStyle: TextStyle(color: Colors.white),
        actionTextColor: BrandColors.orange,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  static ThemeData get darkTheme {
    return ThemeData.dark().copyWith(
      primaryColor: primaryDark,
      scaffoldBackgroundColor: BrandColors.darkBackground,
      canvasColor: BrandColors.darkBackground,
      cardColor: BrandColors.darkSurface,
      dividerColor: BrandColors.darkOutline,
      colorScheme: const ColorScheme.dark(
        primary: primaryDark,
        secondary: secondaryColor,
        tertiary: tertiaryColor,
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
          warning: BrandColors.warning,
          selectedSurface: BrandColors.darkSelectedSurface,
        ),
      ],
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: BrandColors.darkSurface,
      ),
      dialogTheme: const DialogThemeData(
        backgroundColor: BrandColors.darkSurface,
      ),
      appBarTheme: const AppBarTheme(
        backgroundColor: BrandColors.darkBlue,
        foregroundColor: Colors.white,
        elevation: 8,
        centerTitle: true,
        iconTheme: IconThemeData(color: BrandColors.orange),
      ),
      snackBarTheme: const SnackBarThemeData(
        backgroundColor: BrandColors.darkBlue,
        contentTextStyle: TextStyle(color: Colors.white),
        actionTextColor: BrandColors.orange,
        behavior: SnackBarBehavior.floating,
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: BrandColors.orange,
          foregroundColor: Colors.white,
          minimumSize: const Size(double.infinity, 50),
          shape: _buttonShape,
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: BrandColors.orange,
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w500),
        ),
      ),
      iconTheme: const IconThemeData(color: BrandColors.orange),
      textTheme: const TextTheme(
        titleLarge: TextStyle(color: Colors.white, fontWeight: FontWeight.bold),
        bodyMedium: TextStyle(color: Color(0xFFBBBBBB)),
      ),
      inputDecorationTheme: const InputDecorationTheme(
        filled: true,
        fillColor: BrandColors.darkSurfaceVariant,
        border: OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: _borderRadius,
          borderSide: BorderSide(color: BrandColors.orange, width: 2),
        ),
        contentPadding: EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      ),
    );
  }
}
