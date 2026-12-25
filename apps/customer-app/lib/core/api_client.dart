import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/providers/auth_provider.dart';
import 'api_exceptions.dart';
import 'api_response.dart';
import 'config.dart';
import 'token_storage.dart';

/// Provider for the ApiClient singleton.
///
/// Relies on [tokenStorageProvider], which is overridden in main.dart with the
/// app's [TokenStorage] implementation.
final apiClientProvider = Provider<ApiClient>((ref) {
  final storage = ref.watch(tokenStorageProvider);
  return ApiClient(baseUrl: baseUrl, storage: storage);
});

/// Centralized HTTP client using Dio.
///
/// Features:
/// - Base URL from [config]
/// - Bearer token injection via [AuthInterceptor]
/// - Auto token refresh on 401 via [RefreshInterceptor]
/// - Unified error mapping → typed [ApiException] subclasses
/// - Request/response logging in debug mode
class ApiClient {
  late final Dio _dio;
  final TokenStorage _storage;

  /// [dio] is optional and is used to inject a mocked client in tests.
  ApiClient({
    required String baseUrl,
    required TokenStorage storage,
    Dio? dio,
  }) : _storage = storage {
    _dio = dio ??
        Dio(
          BaseOptions(
            baseUrl: baseUrl,
            connectTimeout: const Duration(seconds: 15),
            receiveTimeout: const Duration(seconds: 15),
            sendTimeout: const Duration(seconds: 15),
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
            },
          ),
        );

    _dio.interceptors.addAll([
      AuthInterceptor(_storage),
      RefreshInterceptor(_dio, _storage),
      // Network logging is only enabled in debug builds (gated on kDebugMode so
      // nothing is logged in release). It never logs request headers or bodies
      // — so the Authorization header (bearer token) can't leak — but it DOES
      // log response bodies (which may contain customer data) since that's only
      // in debug/dev diagnostics, never in release.
      if (kDebugMode && dio == null)
        LogInterceptor(
          request: true,
          requestHeader: false,
          requestBody: false,
          responseHeader: false,
          responseBody: true,
          error: true,
          logPrint: (o) => debugPrint('[API] $o'),
        ),
    ]);
  }

  /// Whether a session token is currently available.
  bool get hasSession => _storage.accessToken?.isNotEmpty == true;

  // ---------------------------------------------------------------
  // Public helpers — thin wrappers that map DioExceptions to our types
  // ---------------------------------------------------------------

  Future<ApiResponse<T>> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    T Function(Map<String, dynamic>)? fromJsonT,
    T Function(List<dynamic>)? fromJsonListT,
    CancelToken? cancelToken,
  }) async {
    try {
      final response = await _dio.get<Map<String, dynamic>>(
        path,
        queryParameters: queryParameters,
        cancelToken: cancelToken,
      );
      return _parseResponse(response.data, fromJsonT, fromJsonListT);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ApiResponse<T>> post<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    T Function(Map<String, dynamic>)? fromJsonT,
    T Function(List<dynamic>)? fromJsonListT,
    CancelToken? cancelToken,
    Map<String, dynamic>? headers,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        path,
        data: data,
        queryParameters: queryParameters,
        cancelToken: cancelToken,
        options: headers == null ? null : Options(headers: headers),
      );
      return _parseResponse(response.data, fromJsonT, fromJsonListT);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ApiResponse<T>> patch<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    T Function(Map<String, dynamic>)? fromJsonT,
    T Function(List<dynamic>)? fromJsonListT,
    CancelToken? cancelToken,
    Map<String, dynamic>? headers,
  }) async {
    try {
      final response = await _dio.patch<Map<String, dynamic>>(
        path,
        data: data,
        queryParameters: queryParameters,
        cancelToken: cancelToken,
        options: headers == null ? null : Options(headers: headers),
      );
      return _parseResponse(response.data, fromJsonT, fromJsonListT);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ApiResponse<T>> put<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    T Function(Map<String, dynamic>)? fromJsonT,
    T Function(List<dynamic>)? fromJsonListT,
    CancelToken? cancelToken,
    Map<String, dynamic>? headers,
  }) async {
    try {
      final response = await _dio.put<Map<String, dynamic>>(
        path,
        data: data,
        queryParameters: queryParameters,
        cancelToken: cancelToken,
        options: headers == null ? null : Options(headers: headers),
      );
      return _parseResponse(response.data, fromJsonT, fromJsonListT);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<ApiResponse<T>> delete<T>(
    String path, {
    dynamic data,
    Map<String, dynamic>? queryParameters,
    T Function(Map<String, dynamic>)? fromJsonT,
    T Function(List<dynamic>)? fromJsonListT,
    CancelToken? cancelToken,
    Map<String, dynamic>? headers,
  }) async {
    try {
      final response = await _dio.delete<Map<String, dynamic>>(
        path,
        data: data,
        queryParameters: queryParameters,
        cancelToken: cancelToken,
        options: headers == null ? null : Options(headers: headers),
      );
      return _parseResponse(response.data, fromJsonT, fromJsonListT);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  // ---------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------

  ApiResponse<T> _parseResponse<T>(
    Map<String, dynamic>? body,
    T Function(Map<String, dynamic>)? fromJsonT,
    T Function(List<dynamic>)? fromJsonListT,
  ) {
    if (body == null) {
      return const ApiResponse(success: false, message: 'Empty response');
    }
    return ApiResponse<T>.fromJson(
      body,
      fromJsonT: fromJsonT,
      fromJsonListT: fromJsonListT,
    );
  }

  ApiException _mapDioError(DioException error) {
    final statusCode = error.response?.statusCode;
    final data = error.response?.data;
    final message = _extractMessage(data) ?? _friendlyDefault(statusCode, error.type);

    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.connectionError:
        return NetworkException(message: 'Connection failed. Check your internet.');

      case DioExceptionType.cancel:
        return ApiException(message: 'Request cancelled', statusCode: 0);

      case DioExceptionType.badResponse:
        return _mapStatusCodeError(statusCode, message, data);

      case DioExceptionType.badCertificate:
        return NetworkException(message: 'SSL certificate error');

      case DioExceptionType.unknown:
        return NetworkException(message: 'Something went wrong');

      case DioExceptionType.transformTimeout:
        return NetworkException(message: 'Request timed out during processing');
    }
  }

  ApiException _mapStatusCodeError(int? code, String msg, dynamic data) {
    switch (code) {
      case 400:
        final fields400 = _extractFieldErrors(data);
        if (fields400 != null && fields400.isNotEmpty) {
          return ValidationException(message: msg, data: data, fieldErrors: fields400);
        }
        return ApiException(message: msg, statusCode: 400, data: data);
      case 401:
        return UnauthorizedException(message: msg, data: data);
      case 403:
        return ForbiddenException(message: msg, data: data);
      case 404:
        return NotFoundException(message: msg, data: data);
      case 409:
        return ConflictException(message: msg, data: data);
      case 422:
        final fieldErrors = _extractFieldErrors(data);
        return ValidationException(
          message: msg,
          data: data,
          fieldErrors: fieldErrors,
        );
      case 429:
        return RateLimitException(message: msg, data: data);
      default:
        if (code != null && code >= 500) {
          return ServerException(message: msg, statusCode: code);
        }
        return ApiException(message: msg, statusCode: code, data: data);
    }
  }

  /// Design error format (8.1): `{ "error": { code, message, details, requestId } }`.
  String? _extractMessage(dynamic data) {
    if (data is Map) {
      final err = data['error'];
      if (err is Map && err['message'] != null) return err['message'].toString();
      return data['message']?.toString();
    }
    return null;
  }

  Map<String, List<String>>? _extractFieldErrors(dynamic data) {
    if (data is! Map) return null;
    final err = data['error'];
    final details = err is Map ? err['details'] : null;
    final errors = details is Map ? details['fields'] : data['errors'];
    if (errors is Map) {
      return errors.map(
        (key, value) => MapEntry(
          key.toString(),
          value is List
              ? value.map((e) => e.toString()).toList()
              : [value.toString()],
        ),
      );
    }
    return null;
  }

  String _friendlyDefault(int? statusCode, DioExceptionType type) {
    if (statusCode != null) {
      switch (statusCode) {
        case 400: return 'Invalid request';
        case 401: return 'Session expired. Please log in again.';
        case 403: return 'You don\'t have permission for this action';
        case 404: return 'Resource not found';
        case 409: return 'This request conflicts with existing data';
        case 422: return 'Please check your input';
        case 429: return 'Too many requests. Please try again later.';
        default:
          if (statusCode >= 500) return 'Server error. Please try again later.';
      }
    }
    return 'Something went wrong. Please try again.';
  }
}

// ---------------------------------------------------------------
// Interceptors
// ---------------------------------------------------------------

/// Injects `Authorization: Bearer <token>` into every request.
class AuthInterceptor extends Interceptor {
  final TokenStorage _storage;

  AuthInterceptor(this._storage);

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    final token = _storage.accessToken;
    if (token != null && token.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $token';
    }
    handler.next(options);
  }
}

/// On 401, tries to refresh the token using the stored refresh token.
/// If refresh succeeds, retries the original request with the new token.
/// If refresh fails, clears the session (forces re-login).
class RefreshInterceptor extends Interceptor {
  final Dio _dio;
  final TokenStorage _storage;

  /// Non-null while a refresh is in-flight — subsequent 401s queue.
  Future<void>? _refreshFuture;

  /// Requests that arrived while a refresh was in-flight.
  final _queue = <_PendingRequest>[];

  RefreshInterceptor(this._dio, this._storage);

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) async {
    if (err.response?.statusCode != 401 || err.requestOptions.extra['isRetry'] == true) {
      handler.next(err);
      return;
    }

    if (_refreshFuture != null) {
      _queue.add(_PendingRequest(
        err.requestOptions,
        errorHandler: handler,
      ));
      return;
    }

    _refreshFuture = _doRefresh(err, handler);
    await _refreshFuture;
    _refreshFuture = null;
  }

  Future<void> _doRefresh(
    DioException originalErr,
    ErrorInterceptorHandler originalHandler,
  ) async {
    try {
      final refreshToken = _storage.refreshToken;
      if (refreshToken == null || refreshToken.isEmpty) {
        await _storage.clear();
        for (final pending in _queue) {
          pending.errorHandler?.next(originalErr);
          pending.requestHandler?.reject(originalErr);
        }
        _queue.clear();
        originalHandler.next(originalErr);
        return;
      }

      // Attempt token refresh using a separate Dio instance to avoid interceptor loops
      final refreshDio = Dio(BaseOptions(
        baseUrl: _dio.options.baseUrl,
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
      if (data == null) {
        await _storage.clear();
        for (final pending in _queue) {
          pending.errorHandler?.next(originalErr);
          pending.requestHandler?.reject(originalErr);
        }
        _queue.clear();
        originalHandler.next(originalErr);
        return;
      }

      // Identity returns { user, tokens: { access: {token}, refresh: {token} } }.
      final tokens = data['tokens'] is Map ? Map<String, dynamic>.from(data['tokens'] as Map) : data;
      final accessData = tokens['access'] as Map<String, dynamic>?;
      final refreshData = tokens['refresh'] as Map<String, dynamic>?;
      final newAccess = accessData?['token']?.toString();
      final newRefresh = refreshData?['token']?.toString();

      if (newAccess != null && newRefresh != null) {
        final user = data['user'] as Map<String, dynamic>? ?? _storage.user ?? <String, dynamic>{};
        await _storage.saveSession(
          user: user,
          tokens: {
            'access': {'token': newAccess},
            'refresh': {'token': newRefresh},
          },
        );

        // Retry the original request with the new token
        originalErr.requestOptions.headers['Authorization'] = 'Bearer $newAccess';
        originalErr.requestOptions.extra['isRetry'] = true;
        final retryResponse = await _dio.fetch(originalErr.requestOptions);
        originalHandler.resolve(retryResponse);

        // Retry queued requests
        for (final pending in _queue) {
          final options = pending.options;
          options.headers['Authorization'] = 'Bearer $newAccess';
          options.extra['isRetry'] = true;
          try {
            final response = await _dio.fetch(options);
            pending.errorHandler?.resolve(response);
            pending.requestHandler?.resolve(response);
          } catch (e) {
            final err = e is DioException ? e : DioException(requestOptions: options, error: e);
            pending.errorHandler?.next(err);
            pending.requestHandler?.reject(err);
          }
        }
      } else {
        await _storage.clear();
        for (final pending in _queue) {
          pending.errorHandler?.next(originalErr);
          pending.requestHandler?.reject(originalErr);
        }
        originalHandler.next(originalErr);
      }
    } catch (e) {
      await _storage.clear();
      for (final pending in _queue) {
        pending.errorHandler?.next(originalErr);
        pending.requestHandler?.reject(originalErr);
      }
      _queue.clear();
      originalHandler.next(originalErr);
    } finally {
      _queue.clear();
    }
  }

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    if (options.extra['isRetry'] == true) {
      handler.next(options);
      return;
    }

    if (_refreshFuture != null) {
      _queue.add(_PendingRequest(options, requestHandler: handler));
      return;
    }
    handler.next(options);
  }
}

class _PendingRequest {
  final RequestOptions options;
  final ErrorInterceptorHandler? errorHandler;
  final RequestInterceptorHandler? requestHandler;

  _PendingRequest(this.options, {this.errorHandler, this.requestHandler});
}
