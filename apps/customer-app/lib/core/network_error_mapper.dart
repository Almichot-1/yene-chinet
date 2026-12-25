import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'api_exceptions.dart';

/// Maps low-level transport/parse errors to user-friendly localized message
/// keys. The technical detail is kept for debug logs only and is never shown
/// to the end user.
class NetworkErrorMapper {
  const NetworkErrorMapper._();

  /// Returns a localization key for the given exception, falling back to
  /// [fallbackKey] when the error is not a known transport error.
  static String keyFor(Object error, {String fallbackKey = 'error.generic'}) {
    if (error is TimeoutException) {
      return 'error.networkTimeout';
    }
    if (error is SocketException) {
      return 'error.networkConnection';
    }
    if (error is http.ClientException) {
      return 'error.networkConnection';
    }
    if (error is HandshakeException) {
      return 'error.networkConnection';
    }
    if (error is NetworkException) {
      return 'error.networkConnection';
    }
    if (error is FormatException) {
      return 'error.invalidResponse';
    }
    // Some repositories catch a transport error and rethrow it as a plain
    // `Exception(<networkKey>)` so screens can localize the key. Unwrap those
    // so `isNetworkFailure`/`message` still recognize the original transport
    // failure (otherwise the retry affordance is silently lost).
    final wrappedKey = _keyFromReThrow(error);
    if (wrappedKey != null) {
      return wrappedKey;
    }
    return fallbackKey;
  }

  static String? _keyFromReThrow(Object error) {
    if (error is! Exception) return null;
    final message = error.toString().replaceFirst('Exception: ', '');
    if (message == 'error.networkTimeout' ||
        message == 'error.networkConnection') {
      return message;
    }
    return null;
  }

  /// Convenience for repositories that already carry a server-provided
  /// message: logs the technical detail, and returns a friendly key when the
  /// thrown error is a transport error. Returns `null` when [error] is not a
  /// known transport/parse error so the server message can be used.
  static String? keyIfNetwork(Object error) {
    final key = keyFor(error);
    if (key == 'error.generic') return null;
    return key;
  }

  /// True when [error] is a transport/connection failure (lost network,
  /// timeout, DNS, TLS) rather than a server business reply or parse error.
  /// When `true` the client flow should treat the call as "did not complete"
  /// and offer a retry / resume once connectivity is back instead of showing a
  /// terminal failure or stalling silently.
  static bool isNetworkFailure(Object error) {
    final key = keyFor(error);
    return key == 'error.networkTimeout' || key == 'error.networkConnection';
  }

  /// Returns a human-friendly English message suitable for a SnackBar/Text,
  /// so screens never leak a raw `$e`/DioException string. Falls back to
  /// [fallback] for non-transport errors.
  static String friendlyMessage(
    Object error, {
    String fallback = 'Something went wrong. Please try again.',
  }) {
    switch (keyFor(error)) {
      case 'error.networkTimeout':
        return 'The connection timed out. Please try again.';
      case 'error.networkConnection':
        return 'Unable to connect. Please check your internet connection.';
      case 'error.invalidResponse':
        return 'The server returned an invalid response.';
      default:
        return fallback;
    }
  }

  /// Preferred entry-point for screens: surfaces the server's own business
  /// message when available (e.g. "Driver already booked") and only falls back
  /// to a generic friendly message for transport/network errors. Never leaks a
  /// raw exception/dio string.
  static String message(
    Object error, {
    String fallback = 'Something went wrong. Please try again.',
  }) {
    if (error is ApiException && error is! NetworkException) {
      final server = error.message;
      if (server.trim().isNotEmpty) return server.trim();
    }
    return friendlyMessage(error, fallback: fallback);
  }

  /// Like [message], but resolves network/format error keys through [tr] so
  /// the user sees a translated string in every locale. Server business
  /// messages are returned as-is (backend is responsible for translation).
  static String localize(
    Object error, {
    required String Function(String key) tr,
    String fallbackKey = 'error.generic',
  }) {
    if (error is String && error.trim().isNotEmpty) {
      if (error.contains('.') && !error.contains(' ')) {
        return tr(error);
      }
      final lower = error.toLowerCase();
      if (lower.contains('invalid credential')) {
        return tr('auth.login.invalidCredentials');
      }
      return error.trim();
    }
    if (error is ApiException && error is! NetworkException) {
      final server = error.message.trim();
      if (server.toLowerCase().contains('invalid credential')) {
        return tr('auth.login.invalidCredentials');
      }
      if (server.isNotEmpty) return server;
    }
    return tr(keyFor(error, fallbackKey: fallbackKey));
  }

  /// Logs the raw technical detail in debug builds.
  static void debugLog(Object error, String context) {
    if (kDebugMode) debugPrint('[$context] ${error.runtimeType}: $error');
  }
}
