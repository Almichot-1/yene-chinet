import 'dart:async';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'api_client.dart';

const _kCachedFcmToken = 'fcm_token';

const _storage = FlutterSecureStorage(
  aOptions: AndroidOptions(encryptedSharedPreferences: true),
);

Future<void> _firebaseMessagingBackgroundHandler(RemoteMessage message) async {
  await Firebase.initializeApp();
  // Background notifications are handled by the OS notification tray.
  // No in-app processing needed here — the handler exists only to wake
  // Firebase so the OS can display the notification.
}

class FirebaseMessagingService {
  static final Completer<void> _ready = Completer<void>();

  /// Completes once [init] has finished (even on failure), so callers can
  /// await it instead of racing the background initialization.
  static Future<void> get ready => _ready.future;

  static String? _cachedToken;
  static StreamSubscription<RemoteMessage>? _foregroundSubscription;
  static StreamSubscription<RemoteMessage>? _notificationTapSubscription;
  static StreamSubscription<String>? _tokenRefreshSubscription;
  static void Function(String newToken)? _onTokenRefreshed;

  static Future<void> init() async {
    try {
      await Firebase.initializeApp();
      FirebaseMessaging.onBackgroundMessage(
        _firebaseMessagingBackgroundHandler,
      );

      _tokenRefreshSubscription?.cancel();
      _tokenRefreshSubscription = FirebaseMessaging.instance.onTokenRefresh
          .listen(_onTokenRefresh);
    } catch (e) {
      if (kDebugMode) debugPrint('FCM init warning: $e');
    } finally {
      if (!_ready.isCompleted) _ready.complete();
    }
  }

  static void setOnTokenRefreshCallback(void Function(String) callback) {
    _onTokenRefreshed = callback;
  }

  static Future<void> _onTokenRefresh(String newToken) async {
    try {
      _cachedToken = newToken;
      await _storage.write(key: _kCachedFcmToken, value: newToken);
    } catch (e) {
      if (kDebugMode) debugPrint('_onTokenRefresh error: $e');
    }
    _onTokenRefreshed?.call(newToken);
  }

  static Future<String?> requestPermissionAndGetToken() async {
    await _ready.future;
    final messaging = FirebaseMessaging.instance;
    final settings = await messaging.requestPermission(
      alert: true,
      badge: true,
      sound: true,
    );
    if (settings.authorizationStatus == AuthorizationStatus.denied) {
      return null;
    }
    final token = await messaging.getToken();
    if (token != null) {
      _cachedToken = token;
      try {
        await _storage.write(key: _kCachedFcmToken, value: token);
      } catch (e) {
        if (kDebugMode) {
          debugPrint('requestPermissionAndGetToken cache error: $e');
        }
      }
    }
    return token;
  }

  static Future<String?> getTokenForLogout() async {
    try {
      final saved = await _storage.read(key: _kCachedFcmToken);
      if (saved != null && saved.isNotEmpty) {
        _cachedToken = saved;
        return saved;
      }
    } catch (e) {
      if (kDebugMode) debugPrint('getTokenForLogout error: $e');
    }
    if (_cachedToken != null) return _cachedToken;
    return null;
  }

  static Future<bool> registerTokenWithClient(
    ApiClient apiClient,
    String fcmToken, {
    String deviceType = 'mobile',
  }) async {
    try {
      final response = await apiClient.post('/notifications/devices', data: {
        'token': fcmToken,
        'deviceType': deviceType,
      });
      if (!response.success) {
        if (kDebugMode) debugPrint('FCM register failed: ${response.message}');
        return false;
      }
      return true;
    } catch (e) {
      if (kDebugMode) debugPrint('FCM register error: $e');
      return false;
    }
  }

  static Future<bool> unregisterTokenWithClient(
    ApiClient apiClient,
    String fcmToken,
  ) async {
    try {
      await apiClient.delete('/notifications/devices/${Uri.encodeComponent(fcmToken)}');
      return true;
    } catch (e) {
      if (kDebugMode) debugPrint('FCM unregister error: $e');
      return false;
    }
  }

  static void onForegroundMessage(
    void Function(RemoteMessage message) handler,
  ) {
    _foregroundSubscription?.cancel();
    _foregroundSubscription = FirebaseMessaging.onMessage.listen(handler);
  }

  static void onNotificationTap(void Function(RemoteMessage message) handler) {
    _notificationTapSubscription?.cancel();
    _notificationTapSubscription = FirebaseMessaging.onMessageOpenedApp.listen(
      handler,
    );
    FirebaseMessaging.instance.getInitialMessage().then((message) {
      if (message != null) handler(message);
    });
  }

  static void dispose() {
    _foregroundSubscription?.cancel();
    _foregroundSubscription = null;
    _notificationTapSubscription?.cancel();
    _notificationTapSubscription = null;
    _tokenRefreshSubscription?.cancel();
    _tokenRefreshSubscription = null;
  }
}
