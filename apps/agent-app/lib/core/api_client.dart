import 'dart:typed_data';

import 'package:dio/dio.dart';

import 'config.dart';
import 'token_storage.dart';

/// Error in the platform format `{ error: { code, message, details, requestId } }`.
class ApiException implements Exception {
  final int? status;
  final String code;
  final String message;
  final Map<String, dynamic>? details;

  const ApiException({this.status, required this.code, required this.message, this.details});

  bool get isNetwork => code == 'NETWORK_ERROR';

  @override
  String toString() => 'ApiException($status, $code): $message';

  static ApiException from(Object error) {
    if (error is ApiException) return error;
    if (error is DioException) {
      final res = error.response;
      final body = res?.data;
      if (body is Map && body['error'] is Map) {
        final e = Map<String, dynamic>.from(body['error'] as Map);
        return ApiException(
          status: res?.statusCode,
          code: e['code']?.toString() ?? 'ERROR',
          message: e['message']?.toString() ?? 'Request failed',
          details: e['details'] is Map ? Map<String, dynamic>.from(e['details'] as Map) : null,
        );
      }
      if (res == null) {
        return const ApiException(code: 'NETWORK_ERROR', message: 'Cannot reach the server. Check your connection.');
      }
      return ApiException(status: res.statusCode, code: 'HTTP_${res.statusCode}', message: 'Request failed (${res.statusCode})');
    }
    return ApiException(code: 'UNKNOWN', message: error.toString());
  }
}

/// A page of results: `{ success, data: [...], meta: { page, limit, total } }`.
class Paged<T> {
  final List<T> items;
  final int page;
  final int limit;
  final int total;
  const Paged(this.items, this.page, this.limit, this.total);
}

/// Dio client for the API Gateway with bearer auth and refresh-token rotation.
class ApiClient {
  final TokenStorage storage;
  final void Function()? onSessionExpired;
  late final Dio _dio;
  final Dio _plain = Dio(BaseOptions(connectTimeout: apiTimeout, receiveTimeout: apiTimeout, sendTimeout: apiTimeout));

  ApiClient({required this.storage, this.onSessionExpired}) {
    _dio = Dio(BaseOptions(
      baseUrl: baseUrl,
      connectTimeout: apiTimeout,
      receiveTimeout: apiTimeout,
      sendTimeout: apiTimeout,
      headers: {'Accept': 'application/json'},
    ));
    _dio.interceptors.add(QueuedInterceptorsWrapper(
      onRequest: (options, handler) {
        final token = storage.accessToken;
        if (token != null && options.extra['noAuth'] != true) {
          options.headers['Authorization'] = 'Bearer $token';
        }
        handler.next(options);
      },
      onError: (error, handler) async {
        final req = error.requestOptions;
        final is401 = error.response?.statusCode == 401;
        if (!is401 || req.extra['noAuth'] == true || req.extra['retried'] == true || storage.refreshToken == null) {
          return handler.next(error);
        }
        final refreshed = await _refresh();
        if (!refreshed) {
          await storage.clear();
          onSessionExpired?.call();
          return handler.next(error);
        }
        req.extra['retried'] = true;
        req.headers['Authorization'] = 'Bearer ${storage.accessToken}';
        try {
          final response = await _dio.fetch<dynamic>(req);
          return handler.resolve(response);
        } on DioException catch (e) {
          return handler.next(e);
        }
      },
    ));
  }

  Future<bool> _refresh() async {
    try {
      final res = await _plain.post<dynamic>(
        '$baseUrl/auth/refresh',
        data: {'refreshToken': storage.refreshToken},
      );
      final body = res.data;
      if (body is Map && body['data'] is Map) {
        await storage.saveSession(Map<String, dynamic>.from(body['data'] as Map));
        return storage.accessToken != null;
      }
    } catch (_) {}
    return false;
  }

  dynamic _unwrap(Response<dynamic> res) {
    final body = res.data;
    if (body is Map && body.containsKey('data')) return body['data'];
    return body;
  }

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) async {
    try {
      return _unwrap(await _dio.get<dynamic>(path, queryParameters: query));
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  Future<Paged<Map<String, dynamic>>> getPaged(String path, {int page = 1, int limit = 20, Map<String, dynamic>? query}) async {
    try {
      final res = await _dio.get<dynamic>(path, queryParameters: {'page': page, 'limit': limit, ...?query});
      final body = res.data;
      final rawItems = body is Map ? body['data'] : body;
      final list = rawItems is List
          ? rawItems
          : (rawItems is Map && rawItems['items'] is List ? rawItems['items'] as List : const []);
      final meta = body is Map && body['meta'] is Map ? body['meta'] as Map : const {};
      return Paged(
        list.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList(),
        (meta['page'] as num?)?.toInt() ?? page,
        (meta['limit'] as num?)?.toInt() ?? limit,
        (meta['total'] as num?)?.toInt() ?? list.length,
      );
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  Future<dynamic> post(String path, {Object? body, Map<String, String>? headers, bool noAuth = false}) async {
    try {
      return _unwrap(await _dio.post<dynamic>(
        path,
        data: body ?? <String, dynamic>{},
        options: Options(headers: headers, extra: {'noAuth': noAuth}),
      ));
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  /// PUT the raw file to a storage-kit pre-signed URL (MinIO/S3), with the headers it returned.
  Future<void> putPresigned(String url, Uint8List bytes, Map<String, String> headers) async {
    try {
      await _plain.put<dynamic>(
        url,
        data: Stream.fromIterable([bytes]),
        options: Options(headers: {...headers, Headers.contentLengthHeader: bytes.length}),
      );
    } catch (e) {
      throw ApiException.from(e);
    }
  }
}
