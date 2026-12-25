import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../../../core/api_client.dart';
import '../../../core/firebase_messaging_service.dart';
import '../../../core/network_error_mapper.dart';
import '../../../core/token_storage.dart';
import '../../../core/connectivity/connectivity_provider.dart';
import '../../../providers/socket_provider.dart';
import '../data/auth_repository.dart';

final sharedPreferencesProvider = Provider<SharedPreferences>((ref) {
  throw UnimplementedError('SharedPreferences must be overridden in main.dart');
});

final tokenStorageProvider = Provider<TokenStorage>((ref) {
  throw UnimplementedError('tokenStorageProvider must be overridden in main.dart');
});

class AuthState {
  final bool isLoading;
  final bool isAuthenticated;
  final bool isGuest;
  final String? error;
  final String? tempPhone;
  final String? accessToken;
  final String? refreshToken;

  AuthState({
    required this.isLoading,
    required this.isAuthenticated,
    required this.isGuest,
    this.error,
    this.tempPhone,
    this.accessToken,
    this.refreshToken,
  });

  factory AuthState.initial() {
    return AuthState(
      isLoading: false,
      isAuthenticated: false,
      isGuest: false,
      error: null,
      tempPhone: null,
      accessToken: null,
      refreshToken: null,
    );
  }

  factory AuthState.guest() {
    return AuthState(
      isLoading: false,
      isAuthenticated: false,
      isGuest: true,
      error: null,
      tempPhone: null,
      accessToken: null,
      refreshToken: null,
    );
  }

  AuthState copyWith({
    bool? isLoading,
    bool? isAuthenticated,
    bool? isGuest,
    String? error,
    String? tempPhone,
    String? accessToken,
    String? refreshToken,
  }) {
    return AuthState(
      isLoading: isLoading ?? this.isLoading,
      isAuthenticated: isAuthenticated ?? this.isAuthenticated,
      isGuest: isGuest ?? this.isGuest,
      error: error,
      tempPhone: tempPhone ?? this.tempPhone,
      accessToken: accessToken ?? this.accessToken,
      refreshToken: refreshToken ?? this.refreshToken,
    );
  }
}

class AuthNotifier extends Notifier<AuthState> {
  static const _tokenRefreshBufferSeconds = 60;
  bool _isLoggingOut = false;
  bool _onTokenRefreshRegistered = false;
  bool _lastRefreshNetworkFailure = false;

  @override
  AuthState build() {
    if (!_onTokenRefreshRegistered) {
      _onTokenRefreshRegistered = true;
      FirebaseMessagingService.setOnTokenRefreshCallback((_) async {
        if (!_isLoggingOut) await _registerFcmToken();
      });
    }

    final storage = ref.read(tokenStorageProvider);
    final accessToken = storage.accessToken;
    final refreshToken = storage.refreshToken;
    final isAuth = accessToken?.isNotEmpty == true;

    if (isAuth) {
      _registerFcmToken();
      _lastRefreshNetworkFailure = false;
      getValidAccessToken().then((token) async {
        if (token != null && !_isLoggingOut) {
          _connectSocket(token: token);
          return;
        }
        if (_isLoggingOut) return;
        // A token exists but it can't be validated/refreshed. Only downgrade
        // to a clean guest state when the token is provably unusable
        // (expired or malformed) AND the refresh attempt didn't fail for a
        // transient network reason — otherwise a flaky connection would force
        // a logout. The authenticated shell stays up with failing fetches and
        // no Login / Create Account entry point only until connectivity
        // returns and a later refresh succeeds.
        if (_tokenIsUnusable(accessToken) && !_lastRefreshNetworkFailure) {
          await ref.read(tokenStorageProvider).clear();
          state = AuthState.guest();
        }
      });

      // Reconnect recovery (C-12): if the initial validation was suppressed
      // because the device happened to be offline, re-evaluate the stored token
      // as soon as a connection returns. Without this, a single transient drop
      // would permanently pin the app to the broken "authenticated shell with
      // no guest/Login entry point" for the rest of the session.
      ref.listen(connectivityProvider, (prev, next) {
        if (next.value != true || _isLoggingOut) return;
        _lastRefreshNetworkFailure = false;
        getValidAccessToken().then((token) async {
          if (_isLoggingOut) return;
          if (token != null && token.isNotEmpty) {
            _connectSocket(token: token);
            return;
          }
          final storage = ref.read(tokenStorageProvider);
          if (storage.accessToken?.isNotEmpty == true &&
              _tokenIsUnusable(storage.accessToken)) {
            await storage.clear();
            if (!_isLoggingOut) state = AuthState.guest();
          }
        });
      });
      return AuthState.initial().copyWith(
        isAuthenticated: true,
        accessToken: accessToken,
        refreshToken: refreshToken,
      );
    }

    return AuthState.guest();
  }

  static bool _tokenIsUnusable(String? token) {
    if (token == null || token.isEmpty) return true;
    try {
      final parts = token.split('.');
      if (parts.length != 3) return true;
      String payload = parts[1];
      while (payload.length % 4 != 0) {
        payload += '=';
      }
      final decoded = utf8.decode(base64Url.decode(payload));
      final Map<String, dynamic> claims = jsonDecode(decoded);
      final exp = claims['exp'] as int?;
      if (exp == null) return true;
      return DateTime.fromMillisecondsSinceEpoch(exp * 1000).isBefore(
        DateTime.now(),
      );
    } catch (_) {
      return true;
    }
  }

  Future<void> enterGuestMode() async {
    await ref.read(tokenStorageProvider).clear();
    state = AuthState.guest();
  }

  Future<String?> getValidAccessToken() async {
    final currentToken = state.accessToken;
    final currentRefresh = state.refreshToken;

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
            if (currentRefresh != null && currentRefresh.isNotEmpty) {
              final repository = ref.read(authRepositoryProvider);
              final result = await repository.refreshTokens(currentRefresh);
              _lastRefreshNetworkFailure = result.isNetworkError;
              if (result.success && result.accessToken != null) {
                final storage = ref.read(tokenStorageProvider);
                final currentUser = result.user ?? storage.user ?? <String, dynamic>{};
                await storage.saveSession(
                  user: currentUser,
                  tokens: {
                    'access': {'token': result.accessToken},
                    if (result.refreshToken != null)
                      'refresh': {'token': result.refreshToken},
                  },
                );
                state = state.copyWith(
                  accessToken: result.accessToken,
                  refreshToken: result.refreshToken ?? currentRefresh,
                );
                return result.accessToken;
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

  Future<AuthSessionResult> login(String phone, String password) async {
    state = state.copyWith(isLoading: true, error: null);
    try {
      final repository = ref.read(authRepositoryProvider);
      final result = await repository.login(phone, password);
      if (result.success) {
        final storage = ref.read(tokenStorageProvider);
        await storage.saveSession(
          user: result.user ?? storage.user ?? <String, dynamic>{},
          tokens: {
            if (result.accessToken != null)
              'access': {'token': result.accessToken},
            if (result.refreshToken != null)
              'refresh': {'token': result.refreshToken},
          },
        );
      }
      state = state.copyWith(
        isLoading: false,
        isAuthenticated: result.success,
        isGuest: result.success ? false : state.isGuest,
        error: result.success ? null : result.errorMessage,
        accessToken: result.success ? result.accessToken : null,
        refreshToken: result.success ? result.refreshToken : null,
      );
      if (result.success) {
        _registerFcmToken();
        if (result.accessToken != null) {
          _connectSocket(token: result.accessToken!);
        }
      }
      return result;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: NetworkErrorMapper.message(e));
      return AuthSessionResult(success: false, errorMessage: NetworkErrorMapper.message(e));
    }
  }

  Future<AuthSessionResult> signInWithGoogle(String phone) async {
    state = state.copyWith(isLoading: true, error: null);
    try {
      state = state.copyWith(
        isLoading: false,
        error: 'auth.google.disabled',
      );
      return const AuthSessionResult(
        success: false,
        errorMessage: 'auth.google.disabled',
      );
    } catch (e) {
      state = state.copyWith(isLoading: false, error: NetworkErrorMapper.message(e));
      return AuthSessionResult(success: false, errorMessage: NetworkErrorMapper.message(e));
    }
  }

  Future<bool> register(
    String fullName,
    String phone,
    String password, {
    String? email,
    String? role,
    String? companyName,
    String? tinNumber,
  }) async {
    state = state.copyWith(isLoading: true, error: null);
    try {
      final repository = ref.read(authRepositoryProvider);
      final result = await repository.register(
        fullName,
        phone,
        password,
        email: email,
        role: role,
        companyName: companyName,
        tinNumber: tinNumber,
      );

      state = state.copyWith(
        isLoading: false,
        tempPhone: result.success
            ? (result.verificationPhone ?? result.normalizedPhone)
            : null,
        error: result.success ? null : result.errorMessage,
        accessToken: null,
        refreshToken: null,
      );
      return result.success;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: NetworkErrorMapper.message(e));
      return false;
    }
  }

  Future<AuthSessionResult> verifyOtp(String otp) async {
    if (state.tempPhone == null) {
      state = state.copyWith(error: 'Session expired or phone missing');
      return const AuthSessionResult(
        success: false,
        errorMessage: 'Session expired or phone missing',
      );
    }

    state = state.copyWith(isLoading: true, error: null);
    try {
      final repository = ref.read(authRepositoryProvider);
      final result = await repository.verifyOtp(state.tempPhone!, otp);
      if (result.success) {
        final storage = ref.read(tokenStorageProvider);
        await storage.saveSession(
          user: result.user ?? storage.user ?? <String, dynamic>{},
          tokens: {
            if (result.accessToken != null)
              'access': {'token': result.accessToken},
            if (result.refreshToken != null)
              'refresh': {'token': result.refreshToken},
          },
        );
      }
      state = state.copyWith(
        isLoading: false,
        isAuthenticated: result.success,
        isGuest: result.success ? false : state.isGuest,
        accessToken: result.success ? result.accessToken : null,
        refreshToken: result.success ? result.refreshToken : null,
      );
      if (result.success) {
        _registerFcmToken();
        if (result.accessToken != null) {
          _connectSocket(token: result.accessToken!);
        }
      }
      return result;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: NetworkErrorMapper.message(e));
      return AuthSessionResult(success: false, errorMessage: NetworkErrorMapper.message(e));
    }
  }

  /// Real resend: POST /auth/otp/send (identity rate-limits to 1/min, 5/hour).
  Future<AuthSessionResult> resendOtp() async {
    final phone = state.tempPhone;
    if (phone == null || phone.isEmpty) {
      return const AuthSessionResult(success: false, errorMessage: 'Session expired or phone missing');
    }
    return ref.read(authRepositoryProvider).resendOtp(phone);
  }

  Future<AuthSessionResult> requestPasswordReset(
    String phone, {
    String? email,
  }) async {
    state = state.copyWith(isLoading: true, error: null);
    try {
      final repository = ref.read(authRepositoryProvider);
      final result = await repository.requestPasswordReset(phone, email: email);
      state = state.copyWith(
        isLoading: false,
        error: result.success ? null : result.errorMessage,
      );
      return result;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: NetworkErrorMapper.message(e));
      return AuthSessionResult(success: false, errorMessage: NetworkErrorMapper.message(e));
    }
  }

  Future<AuthSessionResult> resetPassword({
    required String token,
    required String phone,
    required String newPassword,
  }) async {
    state = state.copyWith(isLoading: true, error: null);
    try {
      final repository = ref.read(authRepositoryProvider);
      final result = await repository.resetPassword(
        token: token,
        phone: phone,
        newPassword: newPassword,
      );
      state = state.copyWith(
        isLoading: false,
        error: result.success ? null : result.errorMessage,
      );
      return result;
    } catch (e) {
      state = state.copyWith(isLoading: false, error: NetworkErrorMapper.message(e));
      return AuthSessionResult(success: false, errorMessage: NetworkErrorMapper.message(e));
    }
  }

  Future<AuthSessionResult> logout() async {
    _isLoggingOut = true;

    ref.read(socketProvider.notifier).disconnect();

    try {
      state = state.copyWith(isLoading: true, error: null);
      AuthSessionResult result = const AuthSessionResult(
        success: true,
        message: 'Logged out',
      );

      final accessToken = await getValidAccessToken();
      final refreshToken = state.refreshToken;

      if (accessToken != null) {
        final fcmToken = await FirebaseMessagingService.getTokenForLogout();
        if (fcmToken != null) {
          await FirebaseMessagingService.unregisterTokenWithClient(
            ref.read(apiClientProvider), fcmToken,
          );
        }

        if (refreshToken != null && refreshToken.isNotEmpty) {
          final repository = ref.read(authRepositoryProvider);
          result = await repository.logout(accessToken, refreshToken);
        }
      }

      final storage = ref.read(tokenStorageProvider);
      await storage.clear();
      state = AuthState.guest();

      return result;
    } finally {
      _isLoggingOut = false;
    }
  }

  Future<void> _registerFcmToken([int retryCount = 0]) async {
    if (_isLoggingOut) return;
    try {
      // Ask for notification permission FIRST so the system dialog appears
      // even if the auth token isn't ready yet.
      final token = await FirebaseMessagingService.requestPermissionAndGetToken();
      if (token == null && !_isLoggingOut) {
        if (kDebugMode) {
          debugPrint(
            'FCM permission denied or token null. Push notifications disabled.',
          );
        }
        return;
      }
      if (token == null || _isLoggingOut) return;

      final accessToken = await getValidAccessToken();
      if (accessToken == null || _isLoggingOut) {
        if (retryCount < 3 && !_isLoggingOut) {
          await Future.delayed(const Duration(seconds: 2));
          await _registerFcmToken(retryCount + 1);
          return;
        }
        return;
      }
      if (!_isLoggingOut) {
        final success = await FirebaseMessagingService.registerTokenWithClient(
          ref.read(apiClientProvider), token,
        );
        if (!success && !_isLoggingOut) {
          if (kDebugMode) {
            debugPrint('FCM register failed — will retry on next opportunity');
          }
          if (retryCount < 3) {
            await Future.delayed(const Duration(seconds: 5));
            await _registerFcmToken(retryCount + 1);
            return;
          }
        }
      }
    } catch (e) {
      if (kDebugMode) debugPrint('FCM token registration failed: $e');
      if (retryCount < 3 && !_isLoggingOut) {
        await Future.delayed(const Duration(seconds: 5));
        return _registerFcmToken(retryCount + 1);
      }
    }
  }

  void _connectSocket({required String token}) {
    ref.read(socketProvider.notifier).connect(
      token: token,
      tokenProvider: getValidAccessToken,
    );
  }
}

final authProvider = NotifierProvider<AuthNotifier, AuthState>(
  AuthNotifier.new,
);
