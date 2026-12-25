import 'package:flutter/material.dart';
import 'package:mobile_driver/core/localization/app_localizations.dart';

/// Shared date formatting utilities for trip history screens.
///
/// Consolidates duplicated `_formatDate` / `_formatDuration` helpers
/// that previously lived in both [history_screen.dart] and
/// [history_detail_screen.dart].
class DateFormatter {
  /// Formats a [DateTime] as a short readable string, e.g. "Jan 15, 2:30 PM".
  ///
  /// Returns an empty string when [dt] is null.
  /// If [context] is provided, translates the month name.
  static String formatDate(DateTime? dt, [BuildContext? context]) {
    if (dt == null) return '';
    final localDt = dt.toLocal();
    final monthKeys = [
      'month_jan', 'month_feb', 'month_mar', 'month_apr', 'month_may', 'month_jun',
      'month_jul', 'month_aug', 'month_sep', 'month_oct', 'month_nov', 'month_dec',
    ];
    final defaultMonths = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    final day = localDt.day;
    final hour = localDt.hour > 12 ? localDt.hour - 12 : (localDt.hour == 0 ? 12 : localDt.hour);
    final minute = localDt.minute.toString().padLeft(2, '0');
    final amPm = localDt.hour >= 12 ? 'PM' : 'AM';
    
    final monthStr = context != null 
        ? context.tr(monthKeys[localDt.month - 1])
        : defaultMonths[localDt.month - 1];

    return '$monthStr $day, $hour:$minute $amPm';
  }

  /// Formats the elapsed time between [start] and [end] as a human-readable
  /// string, e.g. "45 min" or "2 hr 15 min".
  static String formatDuration(DateTime start, DateTime end) {
    final duration = end.difference(start);
    if (duration.inMinutes < 60) {
      return '${duration.inMinutes} min';
    }
    final hours = duration.inHours;
    final minutes = duration.inMinutes % 60;
    return minutes > 0 ? '$hours hr $minutes min' : '$hours hr';
  }
}
