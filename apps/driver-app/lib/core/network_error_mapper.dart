import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'api_exceptions.dart';

/// Maps low-level transport/parse errors to user-friendly localized message
/// keys. The technical detail is kept for debug logs only and is never shown
/// to the end user.
///
/// Ported from the customer app and adapted to the driver's flat translation
/// key set (`common_*`), so callers resolve the returned key through
/// `context.tr(key)`.
class NetworkErrorMapper {
  const NetworkErrorMapper._();

  static const String _connectionKey = 'common_check_connection';
  static const String _timeoutKey = 'common_network_timeout';
  static const String _invalidKey = 'common_error';
  static const String _genericKey = 'common_error';

  /// Returns a localization key for the given exception, falling back to
  /// [fallbackKey] when the error is not a known transport error.
  static String keyFor(Object error, {String fallbackKey = _genericKey}) {
    if (error is TimeoutException) return _timeoutKey;
    if (error is SocketException) return _connectionKey;
    if (error is http.ClientException) return _connectionKey;
    if (error is HandshakeException) return _connectionKey;
    if (error is NetworkException) return _connectionKey;
    if (error is FormatException) return _invalidKey;

    // Some repositories catch a transport error and rethrow it as a plain
    // `Exception(<networkKey>)` so screens can localize the key. Unwrap those
    // so `isNetworkFailure`/`keyFor` still recognize the original transport
    // failure (otherwise the retry affordance is silently lost).
    final wrappedKey = _keyFromReThrow(error);
    if (wrappedKey != null) return wrappedKey;

    return fallbackKey;
  }

  static String? _keyFromReThrow(Object error) {
    if (error is! Exception) return null;
    final message = error.toString().replaceFirst('Exception: ', '');
    if (message == _timeoutKey || message == _connectionKey) {
      return message;
    }
    return null;
  }

  /// Convenience for repositories that already carry a server-provided
  /// message: returns a friendly key when the thrown error is a transport
  /// error, otherwise `null` so the server message can be used.
  static String? keyIfNetwork(Object error) {
    final key = keyFor(error);
    if (key == _genericKey) return null;
    return key;
  }

  /// True when [error] is a transport/connection failure (lost network,
  /// timeout, DNS, TLS) rather than a server business reply or parse error.
  /// When `true` the client flow should treat the call as "did not complete"
  /// and offer a retry / resume once connectivity is back instead of showing a
  /// terminal failure or stalling silently.
  static bool isNetworkFailure(Object error) =>
      keyFor(error) == _timeoutKey || keyFor(error) == _connectionKey;

  /// Preferred entry-point for screens: surfaces the server's own business
  /// message when available (via [translate]) and otherwise a localized
  /// friendly key. Never leaks a raw exception/dio string.
  ///
  /// [translate] resolves a translation key to the current locale, e.g.
  /// `(key) => context.tr(key)`.
  static String displayMessage(
    Object error, {
    required String Function(String key) translate,
    String fallback = 'common_error',
  }) {
    if (error is String && error.trim().isNotEmpty) {
      if (error.contains('_') && !error.contains(' ')) {
        return translate(error);
      }
      return error.trim();
    }
    if (error is ApiException && error is! NetworkException) {
      final server = error.message.trim();
      if (server.isNotEmpty) return server;
    }
    return translate(keyFor(error, fallbackKey: fallback));
  }

  /// Logs the raw technical detail in debug builds.
  static void debugLog(Object error, String context) {
    if (kDebugMode) debugPrint('[$context] ${error.runtimeType}: $error');
  }
}