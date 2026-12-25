import 'package:flutter/material.dart';

/// Single source of truth for all raw brand colors in mobile_customer.
/// Do NOT reference `Color(0x...)` literals anywhere else — use these names.
class BrandColors {
  BrandColors._();

  // ── Primary palette ────────────────────────────────────────────────────────
  static const Color brightRed = Color(0xFFE31E24);
  static const Color darkBlue = Color(0xFF1F3A5F);
  static const Color green = Color(0xFF16A34A);
  static const Color orange = Color(0xFFFF8C00);

  // ── Neutral tones (light-mode semantics) ───────────────────────────────────
  /// Deep teal — used as primary text / icon color in light mode.
  static const Color teal = Color(0xFF1A3E3F);

  /// Slate gray — secondary/subtext in light mode.
  static const Color slateGray = Color(0xFF64748B);

  /// Cool gray — hint / tertiary text in light mode.
  static const Color coolGray = Color(0xFF94A3B8);

  /// Muted navy — body copy in light mode (terms, privacy).
  static const Color bodyText = Color(0xFF334155);

  // ── Surface & background ───────────────────────────────────────────────────
  /// Main scaffold background in light mode.
  static const Color lightBackground = Color(0xFFF8FAFC);

  /// AppBar / settings/support panel background in light mode.
  static const Color appBarSurface = Color(0xFFF1F5F9);

  /// Card / sheet surface in light mode.
  static const Color surface = Color(0xFFFFFFFF);

  /// Subtle inset surface (form fields) in light mode.
  static const Color surfaceVariant = Color(0xFFF7FAFC);

  /// Main scaffold background in dark mode.
  static const Color darkBackground = Color(0xFF0F172A);

  /// Card / sheet surface in dark mode.
  static const Color darkSurface = Color(0xFF1E293B);

  /// Slightly elevated surface in dark mode.
  static const Color darkSurfaceVariant = Color(0xFF334155);

  // ── Outlines & dividers ────────────────────────────────────────────────────
  /// Border / divider in light mode.
  static const Color outline = Color(0xFFE2E8F0);

  /// Border / divider in dark mode.
  static const Color darkOutline = Color(0xFF334155);

  // ── State & interaction ────────────────────────────────────────────────────
  /// Selected / active item highlight surface in light mode.
  static const Color selectedSurface = Color(0xFFEFF6FF);

  /// Selected / active item highlight surface in dark mode.
  static const Color darkSelectedSurface = Color(0xFF1E3A5F);

  /// Warning / caution state color (amber).
  static const Color warning = Color(0xFFF59E0B);
}
