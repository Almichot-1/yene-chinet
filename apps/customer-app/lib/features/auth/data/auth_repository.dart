import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../../../core/network_error_mapper.dart';

class RegisterResult {
  final bool success;
  final String? normalizedPhone;
  final String? verificationPhone;
  final String? errorMessage;

  const RegisterResult({
    required this.success,
    this.normalizedPhone,
    this.verificationPhone,
    this.errorMessage,
  });
}

class AuthSessionResult {
  final bool success;
  final String? message;
  final String? errorMessage;
  final String? accessToken;
  final String? refreshToken;
  final bool requiresPhoneVerification;
  final String? verificationPhone;
  final bool isNetworkError;

  /// Account returned by identity-service (`data.user`) on login, OTP verify
  /// and refresh. Saved with the session.
  final Map<String, dynamic>? user;

  const AuthSessionResult({
    required this.success,
    this.message,
    this.errorMessage,
    this.accessToken,
    this.refreshToken,
    this.requiresPhoneVerification = false,
    this.verificationPhone,
    this.isNetworkError = false,
    this.user,
  });
}

/// Reads `data.user` and `data.tokens.{access,refresh}.token` (identity-service).
AuthSessionResult _sessionFrom(
  bool success,
  Map<String, dynamic>? data,
  String? message,
  String failureText,
) {
  final tokens = data?['tokens'];
  final access = tokens is Map ? tokens['access'] : null;
  final refresh = tokens is Map ? tokens['refresh'] : null;
  final user = data?['user'];
  return AuthSessionResult(
    success: success,
    message: message,
    errorMessage: success ? null : message ?? failureText,
    accessToken: access is Map ? access['token']?.toString() : null,
    refreshToken: refresh is Map ? refresh['token']?.toString() : null,
    user: user is Map ? Map<String, dynamic>.from(user) : null,
  );
}

abstract class AuthRepository {
  Future<AuthSessionResult> login(String phone, String password);
  Future<RegisterResult> register(
    String fullName,
    String phone,
    String password, {
    String? email,
    String? role,
    String? companyName,
    String? tinNumber,
  });
  Future<AuthSessionResult> verifyOtp(String phone, String otp);
  Future<AuthSessionResult> resendOtp(String phone, {String purpose = 'REGISTER'});
  Future<AuthSessionResult> logout(String accessToken, String refreshToken);
  Future<AuthSessionResult> requestPasswordReset(String phone, {String? email});
  Future<AuthSessionResult> resetPassword({
    required String token,
    required String phone,
    required String newPassword,
  });
  Future<AuthSessionResult> refreshTokens(String refreshToken);
}

class ApiAuthRepository implements AuthRepository {
  final ApiClient _api;

  ApiAuthRepository(this._api);

  String _normalizePhoneForRequest(String phone) {
    final cleaned = phone.replaceAll(RegExp(r'[\s\-]'), '').trim();
    if (cleaned.startsWith('+251') && cleaned.length >= 13) {
      return '0${cleaned.substring(4)}';
    }
    if (cleaned.startsWith('251') && cleaned.length >= 12) {
      return '0${cleaned.substring(3)}';
    }
    return cleaned;
  }

  /// Maps an ApiClient transport/server error to a user-friendly message,
  /// preferring the server's own message for non-network failures.
  String _friendly(Object error, String fallback) =>
      NetworkErrorMapper.message(error, fallback: fallback);

  @override
  Future<AuthSessionResult> login(String phone, String password) async {
    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/auth/login',
        data: {
          'phone': _normalizePhoneForRequest(phone),
          'password': password,
        },
      );
      return _sessionFrom(
        response.success,
        response.data,
        response.message,
        'Login failed. Try again.',
      );
    } on Exception catch (e) {
      return AuthSessionResult(
        success: false,
        errorMessage: _friendly(e, 'Unable to login right now. Please try again.'),
      );
    }
  }

  @override
  Future<RegisterResult> register(
    String fullName,
    String phone,
    String password, {
    String? email,
    String? role,
    String? companyName,
    String? tinNumber,
  }) async {
    try {
      final requestPhone = _normalizePhoneForRequest(phone);
      final payload = <String, dynamic>{
        'fullName': fullName.trim(),
        'phone': requestPhone,
        'password': password,
      };

      if (role != null && role.isNotEmpty) {
        payload['role'] = role;
      }
      if (companyName != null && companyName.trim().isNotEmpty) {
        payload['companyName'] = companyName.trim();
      }
      if (tinNumber != null && tinNumber.trim().isNotEmpty) {
        payload['tinNumber'] = tinNumber.trim();
      }

      final normalizedEmail = email?.trim();
      if (normalizedEmail != null && normalizedEmail.isNotEmpty) {
        payload['email'] = normalizedEmail;
      }

      final response = await _api.post<Map<String, dynamic>>(
        '/auth/register',
        data: payload,
      );

      if (response.success) {
        final user = response.data?['user'];
        final normalizedPhone =
            user is Map<String, dynamic> ? user['phone'] as String? : null;

        return RegisterResult(
          success: true,
          normalizedPhone: normalizedPhone ?? phone.trim(),
          verificationPhone: requestPhone,
        );
      }

      return RegisterResult(
        success: false,
        errorMessage:
            response.message?.toString() ?? 'Registration failed. Try again.',
      );
    } on Exception catch (e) {
      return RegisterResult(
        success: false,
        errorMessage:
            _friendly(e, 'Unable to register right now. Please try again.'),
      );
    }
  }

  @override
  Future<AuthSessionResult> verifyOtp(String phone, String otp) async {
    final normalized = otp.trim();
    if (normalized.length != 6 ||
        !normalized.codeUnits.every((code) => code >= 48 && code <= 57)) {
      return const AuthSessionResult(
        success: false,
        errorMessage: 'OTP must be 6 digits.',
      );
    }

    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/auth/otp/verify',
        data: {
          'phone': _normalizePhoneForRequest(phone),
          'code': normalized,
        },
      );
      return _sessionFrom(
        response.success,
        response.data,
        response.message,
        'OTP verification failed.',
      );
    } on Exception catch (e) {
      return AuthSessionResult(
        success: false,
        errorMessage:
            _friendly(e, 'Unable to verify OTP right now. Please try again.'),
      );
    }
  }

  @override
  Future<AuthSessionResult> resendOtp(String phone, {String purpose = 'REGISTER'}) async {
    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/auth/otp/send',
        data: {'phone': _normalizePhoneForRequest(phone), 'purpose': purpose},
      );
      return AuthSessionResult(
        success: response.success,
        message: response.message,
        errorMessage: response.success ? null : response.message ?? 'Unable to resend code.',
      );
    } on Exception catch (e) {
      return AuthSessionResult(
        success: false,
        errorMessage: _friendly(e, 'Unable to resend code right now.'),
      );
    }
  }

  @override
  Future<AuthSessionResult> logout(
    String accessToken,
    String refreshToken,
  ) async {
    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/auth/logout',
        data: {'refreshToken': refreshToken},
      );

      return AuthSessionResult(
        success: response.success,
        message: response.message?.toString() ?? 'Logout successful',
        errorMessage: response.success
            ? null
            : response.message?.toString() ?? 'Logout failed. Try again.',
      );
    } on Exception catch (e) {
      return AuthSessionResult(
        success: false,
        errorMessage:
            _friendly(e, 'Unable to contact server. Logged out locally.'),
      );
    }
  }

  @override
  Future<AuthSessionResult> requestPasswordReset(
    String phone, {
    String? email,
  }) async {
    try {
      final payload = <String, dynamic>{
        'phone': _normalizePhoneForRequest(phone),
      };
      final normalizedEmail = email?.trim();
      if (normalizedEmail != null && normalizedEmail.isNotEmpty) {
        payload['email'] = normalizedEmail;
      }

      final response =
          await _api.post<Map<String, dynamic>>('/auth/forgot-password', data: payload);

      return AuthSessionResult(
        success: response.success,
        message: response.message,
        errorMessage: response.success
            ? null
            : response.message?.toString() ?? 'Unable to request password reset.',
      );
    } on Exception catch (e) {
      return AuthSessionResult(
        success: false,
        errorMessage: _friendly(
            e, 'Unable to request password reset right now.'),
      );
    }
  }

  @override
  Future<AuthSessionResult> resetPassword({
    required String token,
    required String phone,
    required String newPassword,
  }) async {
    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/auth/reset-password',
        data: {
          'token': token.trim(),
          'phone': _normalizePhoneForRequest(phone),
          'newPassword': newPassword,
        },
      );

      return AuthSessionResult(
        success: response.success,
        message: response.message,
        errorMessage: response.success
            ? null
            : response.message?.toString() ?? 'Password reset failed.',
      );
    } on Exception catch (e) {
      return AuthSessionResult(
        success: false,
        errorMessage:
            _friendly(e, 'Unable to reset password right now. Please try again.'),
      );
    }
  }

  @override
  Future<AuthSessionResult> refreshTokens(String refreshToken) async {
    try {
      final response = await _api.post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {'refreshToken': refreshToken},
      );
      return _sessionFrom(
        response.success,
        response.data,
        response.message,
        'Token refresh failed.',
      );
    } on Exception catch (e) {
      return AuthSessionResult(
        success: false,
        isNetworkError: NetworkErrorMapper.keyIfNetwork(e) != null,
        errorMessage: _friendly(e, 'Unable to refresh session.'),
      );
    }
  }
}

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return ApiAuthRepository(ref.watch(apiClientProvider));
});
