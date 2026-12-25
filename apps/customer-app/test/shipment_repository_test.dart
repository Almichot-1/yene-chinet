import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;

import 'package:mobile_customer/core/api_client.dart';
import 'package:mobile_customer/core/api_exceptions.dart';
import 'package:mobile_customer/core/network_error_mapper.dart';
import 'package:mobile_customer/core/token_storage.dart';
import 'package:mobile_customer/features/home/data/shipment_repository.dart';

class _FakeStorage implements TokenStorage {
  @override
  String? accessToken = 'test-token';

  @override
  String? refreshToken;

  @override
  Map<String, dynamic>? user;

  @override
  Future<void> saveSession({
    required Map<String, dynamic> user,
    required Map<String, dynamic> tokens,
  }) async {}

  @override
  Future<void> clear() async {}
}

/// Adapter that always throws the given [DioException].
class _ThrowingAdapter implements HttpClientAdapter {
  final DioException error;

  _ThrowingAdapter(this.error);

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    throw error;
  }
}

Dio _dioThatThrows(DioExceptionType type) {
  final dio = Dio();
  dio.httpClientAdapter = _ThrowingAdapter(
    DioException(requestOptions: RequestOptions(path: '/'), type: type),
  );
  return dio;
}

ApiShipmentRepository _repo(Dio dio) {
  return ApiShipmentRepository(
    ApiClient(
      baseUrl: 'http://test',
      storage: _FakeStorage(),
      dio: dio,
    ),
  );
}

void main() {
  group('NetworkErrorMapper.keyFor', () {
    test('maps transport errors to friendly keys', () {
      expect(NetworkErrorMapper.keyFor(TimeoutException('t')),
          'error.networkTimeout');
      expect(NetworkErrorMapper.keyFor(const SocketException('c')),
          'error.networkConnection');
      expect(NetworkErrorMapper.keyFor(http.ClientException('c')),
          'error.networkConnection');
      expect(NetworkErrorMapper.keyFor(NetworkException(message: 'n')),
          'error.networkConnection');
      expect(NetworkErrorMapper.keyFor(const FormatException('f')),
          'error.invalidResponse');
    });

    test('falls back to generic for non-transport errors', () {
      expect(NetworkErrorMapper.keyFor(StateError('x')), 'error.generic');
      expect(NetworkErrorMapper.keyFor(const ServerException(message: 's')),
          'error.generic');
    });

    test('keyIfNetwork returns null for non-network errors (rethrow path)',
        () {
      expect(NetworkErrorMapper.keyIfNetwork(StateError('x')), isNull);
      expect(
        NetworkErrorMapper.keyIfNetwork(
            const ServerException(message: 's')),
        isNull,
      );
      expect(
        NetworkErrorMapper.keyIfNetwork(NetworkException(message: 'n')),
        'error.networkConnection',
      );
    });
  });

  group('ApiShipmentRepository error surfacing', () {
    test('getActiveShipments throws friendly key on network error', () async {
      final repo = _repo(_dioThatThrows(DioExceptionType.connectionError));
      expect(
        () => repo.getActiveShipments(accessToken: 'token'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('error.networkConnection'),
          ),
        ),
      );
    });

    test('getActiveShipmentCount throws friendly key on timeout', () async {
      final repo = _repo(_dioThatThrows(DioExceptionType.receiveTimeout));
      expect(
        () => repo.getActiveShipmentCount(accessToken: 'token'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('error.networkConnection'),
          ),
        ),
      );
    });

    test('getOnlineDriversCount throws friendly key on timeout', () async {
      final repo = _repo(_dioThatThrows(DioExceptionType.receiveTimeout));
      expect(
        () => repo.getOnlineDriversCount(accessToken: 'token'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('error.networkConnection'),
          ),
        ),
      );
    });

    test('getPendingInvoiceCount throws friendly key on timeout', () async {
      final repo = _repo(_dioThatThrows(DioExceptionType.receiveTimeout));
      expect(
        () => repo.getPendingInvoiceCount(accessToken: 'token'),
        throwsA(
          isA<Exception>().having(
            (e) => e.toString(),
            'message',
            contains('error.networkConnection'),
          ),
        ),
      );
    });

    test('getActiveShipments returns [] when no token is provided', () async {
      final repo = _repo(_dioThatThrows(DioExceptionType.connectionError));
      final result = await repo.getActiveShipments(accessToken: null);
      expect(result, isEmpty);
    });
  });
}
