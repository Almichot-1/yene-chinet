import 'package:flutter/material.dart';

import '../localization/app_localizations.dart';

/// Shows a non-blocking snackbar with a localized "Retry" action.
///
/// Central helper for the Q-4 offline/network-resilience work: when a request
/// fails because the connection dropped, surfaces the friendly message and lets
/// the user retry in-place instead of forcing them to leave the screen.
///
/// [message] should already be localized (typically
/// `NetworkErrorMapper.displayMessage`). A retry action is only shown when
/// [onRetry] is provided.
void showRetrySnackBar(
  BuildContext context, {
  required String message,
  VoidCallback? onRetry,
  Color? backgroundColor,
  Duration duration = const Duration(seconds: 6),
}) {
  final messenger = ScaffoldMessenger.of(context);
  messenger.hideCurrentSnackBar();
  messenger.showSnackBar(
    SnackBar(
      content: Text(message),
      duration: duration,
      backgroundColor: backgroundColor,
      action: onRetry == null
          ? null
          : SnackBarAction(
              label: context.tr('common_retry'),
              onPressed: onRetry,
            ),
    ),
  );
}