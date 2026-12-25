import 'package:flutter/material.dart';

import 'localization/app_localizations.dart';

/// Wraps [context.tr] with a safety check: if [key] looks like a raw backend
/// message (contains spaces, starts with lowercase, or is empty/null) instead
/// of a translation key, returns the localized [fallback] string instead.
///
/// Translation keys are always `dot.separated.camelCase` (e.g.
/// `error.generic`, `profile.picture.updated`). Raw backend messages contain
/// spaces or start with uppercase sentences. This heuristic catches all known
/// leak patterns without requiring a lookup table.
String safeTr(
  BuildContext context,
  String? key, {
  String fallback = 'error.generic',
}) {
  if (key == null || key.isEmpty) return context.tr(fallback);
  if (key.contains(' ')) return context.tr(fallback);
  if (key[0] != key[0].toLowerCase()) return context.tr(fallback);
  if (!key.contains('.')) return context.tr(fallback);
  return context.tr(key);
}
