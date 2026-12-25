import 'package:flutter/material.dart';

import 'localization/app_localizations.dart';

String safeTr(
  BuildContext context,
  String? key, {
  String fallback = 'common_error',
}) {
  if (key == null || key.trim().isEmpty) {
    return fallback.isEmpty ? '' : context.tr(fallback);
  }
  final trimmed = key.trim();
  if (!trimmed.contains(' ')) {
    final translated = context.tr(trimmed);
    if (translated.isNotEmpty && translated != trimmed) {
      return translated;
    }
  }
  return trimmed;
}
