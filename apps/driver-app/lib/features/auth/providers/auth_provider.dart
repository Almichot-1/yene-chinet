import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../../../core/api_exceptions.dart';
import '../../../core/config.dart';
import '../../../core/firebase_messaging_service.dart';
import '../../../providers/socket_provider.dart';
import '../../home/providers/trip_provider.dart';
import '../../home/providers/app_preferences_provider.dart';
import '../../home/providers/notification_provider.dart';
enum AuthStatus { initial, authenticated, unauthenticated, loading }

class AuthState {
  final AuthStatus status;
  final String? userId;
  final String? fullName;
  final String? phone;
  final String? role;
  final String? errorMessage;
  final Object? error;

  const AuthState({
    required this.status,
    this.userId,
    this.fullName,
    this.phone,
    this.role,
    this.errorMessage,
    this.error,
  });

  factory AuthState.initial() => const AuthState(status: AuthStatus.initial);

  factory AuthState.authenticated(Map<String, dynamic> user) => AuthState(
        status: AuthStatus.authenticated,
        userId: user['id']?.toString(),
        fullName: user['fullName']?.toString(),
        phone: user['phone']?.toString(),
        role: user['role']?.toString(),
        error: null,
      );

  factory AuthState.unauthenticated([String? error, Object? rawError]) => AuthState(
        status: AuthStatus.unauthenticated,
        errorMessage: error,
        error: rawError,
      );

  factory AuthState.loading() => const AuthState(status: AuthStatus.loading);

  AuthState copyWith({AuthStatus? status, String? errorMessage}) => AuthState(
        status: status ?? this.status,
        userId: userId,
        fullName: fullName,
        phone: phone,
        role: role,
        errorMessage: errorMessage,
        error: error,
      );
}

final authProvider = NotifierProvider<AuthNotifier, AuthState>(
  AuthNotifier.new,
);

final authStatusProvider = Provider<AuthStatus>((ref) {
  return ref.watch(authProvider).status;
});

final isAuthenticatedProvider = Provider<bool>((ref) {
  return ref.watch(authProvider).status == AuthStatus.authenticated;
});

class AuthNotifier extends Notifier<AuthState> {
  static const _tokenRefreshBufferSeconds = 60;
  bool _isLoggingOut = false;
  bool _onTokenRefreshRegistered = false;

  @override
  AuthState build() {
    if (!_onTokenRefreshRegistered) {
      _onTokenRefreshRegistered = true;
      FirebaseMessagingService.setOnTokenRefreshCallback((_) {
        if (!_isLoggingOut) registerFcmToken();
      });
    }

    final authSession = ref.read(authSessionProvider);
    final user = authSession.user;
    if (user != null && authSession.accessToken != null) {
      registerFcmToken();
      getValidAccessToken().then((_) => _connectSocket(user: user));
      return AuthState.authenticated(user);
    }
    return AuthState.unauthenticated();
  }

  Future<String?> getValidAccessToken() async {
    final authSession = ref.read(authSessionProvider);
    final currentToken = authSession.accessToken;
    if (currentToken == null || currentToken.isEmpty) return null;

    try {
      final parts = currentToken.split('.');
      if (parts.length == 3) {
        String payload = parts[1];
        while (payload.length % 4 != 0) {
          payload += '=';
        }
        final decoded = utf8.decode(base64Url.decode(payload));
        final Map<String, dynamic> claims = jsonDecode(decoded);
        final exp = claims['exp'] as int?;
        if (exp != null) {
          final expiryTime = DateTime.fromMillisecondsSinceEpoch(exp * 1000);
          if (expiryTime.isBefore(
            DateTime.now().add(const Duration(seconds: _tokenRefreshBufferSeconds)),
          )) {
            final refreshToken = authSession.refreshToken;
            if (refreshToken != null && refreshToken.isNotEmpty) {
              final refreshDio = Dio(BaseOptions(
                baseUrl: baseUrl,
                connectTimeout: const Duration(seconds: 15),
                receiveTimeout: const Duration(seconds: 15),
                headers: {'Content-Type': 'application/json'},
              ));
              final response = await refreshDio.post<Map<String, dynamic>>(
                '/auth/refresh',
                data: {'refreshToken': refreshToken},
              );
              final body = response.data;
              final data = body?['data'] as Map<String, dynamic>?;
              // Identity returns { user, tokens: { access, refresh } }.
              final tokenData = data?['tokens'] is Map
                  ? Map<String, dynamic>.from(data!['tokens'] as Map)
                  : data;
              final accessData = tokenData?['access'] as Map<String, dynamic>?;
              final refreshData = tokenData?['refresh'] as Map<String, dynamic>?;
              final newAccess = accessData?['token']?.toString();
              final newRefresh = refreshData?['token']?.toString();

              if (newAccess != null) {
                final user = data?['user'] as Map<String, dynamic>? ??
                    authSession.user ??
                    <String, dynamic>{};
                await authSession.saveSession(
                  user: user,
                  tokens: {
                    'access': {'token': newAccess},
                    if (newRefresh != null)
                      'refresh': {'token': newRefresh},
                  },
                );
                return newAccess;
              }
            }
            return null;
          }
        }
      } else {
        return null;
      }
    } catch (e) {
      if (kDebugMode) debugPrint('getValidAccessToken error: $e');
      return null;
    }

    return currentToken;
  }

  Future<bool> login({
    required String phone,
    required String password,
  }) async {
    state = AuthState.loading();

    try {
      final apiClient = ref.read(apiClientProvider);
      final response = await apiClient.post('/auth/login', data: {
        'phone': phone,
        'password': password,
      });

      final success = response.success;
      final body = response.data as Map<String, dynamic>?;
      final user = body?['user'] as Map<String, dynamic>?;
      final tokens = body?['tokens'] as Map<String, dynamic>?;

      if (!success || user == null || tokens == null) {
        final msg = response.message ?? 'Login failed';
        state = AuthState.unauthenticated(msg);
        return false;
      }

      if (user['role']?.toString() != 'DRIVER') {
        state = AuthState.unauthenticated('This app is for drivers. Please use the right app for your account.');
        return false;
      }

      final authSession = ref.read(authSessionProvider);
      await authSession.saveSession(user: user, tokens: tokens);
      state = AuthState.authenticated(user);
      registerFcmToken();
      _connectSocket(user: user);
      return true;
    } on ApiException catch (e) {
      state = AuthState.unauthenticated(e.message, e);
      return false;
    } catch (e) {
      state = AuthState.unauthenticated(null, e);
      return false;
    }
  }

  Future<void> logout() async {
    _isLoggingOut = true;

    ref.read(socketProvider.notifier).disconnect();

    try {
      final apiClient = ref.read(apiClientProvider);

      // FCM unregister must happen before server logout so the token is still valid.
      final fcmToken = await FirebaseMessagingService.getTokenForLogout();
      if (fcmToken != null) {
        await FirebaseMessagingService.unregisterTokenWithClient(apiClient, fcmToken);
      }

      try {
        await apiClient.post('/auth/logout', data: {
          if (ref.read(authSessionProvider).refreshToken != null)
            'refreshToken': ref.read(authSessionProvider).refreshToken,
        });
      } catch (e) {
        if (kDebugMode) debugPrint('Server logout error (non-fatal): $e');
      }
    } catch (e) {
      if (kDebugMode) debugPrint('FCM unregister on logout error: $e');
    } finally {
      ref.read(activeTripProvider.notifier).reset();
      ref.read(appPreferencesProvider.notifier).reset();
      // Cross-user reset: a subsequent login must never show the previous
      // user's unread-count or notification list.
      ref.invalidate(unreadCountProvider);
      ref.invalidate(notificationListProvider);
      final authSession = ref.read(authSessionProvider);
      await authSession.clear();
      state = AuthState.unauthenticated();
      _isLoggingOut = false;
    }
  }

  void clearError() {
    state = state.copyWith(errorMessage: null);
  }

  Future<void> refreshSession() async {
    final authSession = ref.read(authSessionProvider);
    final user = authSession.user;
    if (user != null && authSession.accessToken != null) {
      state = AuthState.authenticated(user);
    } else {
      state = AuthState.unauthenticated();
    }
  }

  Future<void> registerFcmToken([int retryCount = 0]) async {
    if (_isLoggingOut) return;
    try {
      final token = await FirebaseMessagingService.requestPermissionAndGetToken();
      if (token == null && !_isLoggingOut) {
        if (kDebugMode) {
          debugPrint(
            'FCM permission denied or token null. Push notifications disabled.',
          );
        }
        return;
      }
      if (token != null && !_isLoggingOut) {
        final apiClient = ref.read(apiClientProvider);
        await FirebaseMessagingService.registerTokenWithClient(apiClient, token);
      }
    } catch (e) {
      if (kDebugMode) debugPrint('FCM token registration failed: $e');
      if (retryCount < 3 && !_isLoggingOut) {
        await Future.delayed(const Duration(seconds: 5));
        return registerFcmToken(retryCount + 1);
      }
    }
  }

  Future<void> unregisterFcmToken() async {
    try {
      final fcmToken = await FirebaseMessagingService.getTokenForLogout();
      if (fcmToken != null) {
        final apiClient = ref.read(apiClientProvider);
        await FirebaseMessagingService.unregisterTokenWithClient(apiClient, fcmToken);
      }
    } catch (e) {
      if (kDebugMode) debugPrint('FCM token unregistration failed: $e');
    }
  }

  void _connectSocket({required Map<String, dynamic> user}) {
    final userId = user['id']?.toString();
    if (userId == null) return;
    final token = ref.read(authSessionProvider).accessToken;
    if (token == null) return;
    ref.read(socketProvider.notifier).connect(
      userId: userId,
      token: token,
      tokenProvider: getValidAccessToken,
    );
  }
}
