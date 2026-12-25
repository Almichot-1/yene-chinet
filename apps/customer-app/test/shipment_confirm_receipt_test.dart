import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:mobile_customer/core/api_client.dart';
import 'package:mobile_customer/core/api_exceptions.dart';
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

/// Adapter that serves a canned envelope per request and records every call so
/// tests can assert whether a follow-up request was actually issued.
class _ScriptedAdapter implements HttpClientAdapter {
  _ScriptedAdapter({
    required this.onPut,
    this.onGet,
    this.throwOnGet,
  });

  final Map<String, dynamic> Function() onPut;
  final Map<String, dynamic> Function()? onGet;

  /// When set, the detail GET fails at the transport level, which is how a
  /// real dropped connection behaves mid-refresh.
  final DioExceptionType? throwOnGet;

  final List<String> calls = [];

  int get detailFetches =>
      calls.where((c) => c.startsWith('GET')).length;

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final method = options.method.toUpperCase();
    calls.add('$method ${options.path}');

    final Map<String, dynamic> body;
    // The confirmation is POST /orders/:id/confirm-delivery now (was PUT
    // /shipments/:id/customer-confirm); both are scripted by onPut.
    if (method == 'PUT' || method == 'POST') {
      body = onPut();
    } else if (method == 'GET') {
      final failure = throwOnGet;
      if (failure != null) {
        throw DioException(
          requestOptions: RequestOptions(path: options.path),
          type: failure,
        );
      }
      final handler = onGet;
      if (handler == null) {
        body = {'success': true, 'data': null};
      } else {
        body = handler();
      }
    } else {
      body = {'success': true, 'data': null};
    }

    return ResponseBody.fromString(
      jsonEncode(body),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }
}

ApiShipmentRepository _repoWith(_ScriptedAdapter adapter) {
  final dio = Dio();
  dio.httpClientAdapter = adapter;
  return ApiShipmentRepository(
    ApiClient(
      baseUrl: 'http://test',
      storage: _FakeStorage(),
      dio: dio,
    ),
  );
}

/// A complete shipment view: every field `_isCompleteShipmentPayload` requires.
Map<String, dynamic> _fullShipmentPayload() => {
      'id': '11111111-1111-1111-1111-111111111111',
      'status': 'completed',
      'estimatedPrice': 1500,
      'totalPrice': 1650,
      'currency': 'ETB',
      'pickup': {
        'label': 'Bole',
        'addressLine1': 'Bole',
        'city': 'Addis Ababa',
        'latitude': 9.0,
        'longitude': 38.7,
      },
      'destination': {
        'label': 'Sarbet',
        'addressLine1': 'Sarbet',
        'city': 'Addis Ababa',
        'latitude': 9.01,
        'longitude': 38.72,
      },
      'customerConfirmedAt': '2026-10-03T10:00:00.000Z',
    };

void main() {
  group('customerConfirmReceipt', () {
    test(
        'does not issue a follow-up detail request when the confirm response is complete',
        () async {
      // The defect: the completeness check looked for `driverName`, a field no
      // shipment view returns, so a second request always followed a
      // successful confirmation.
      final adapter = _ScriptedAdapter(
        onPut: () => {
          'success': true,
          'message': 'Receipt confirmed successfully',
          'data': _fullShipmentPayload(),
        },
      );
      final repo = _repoWith(adapter);

      final result = await repo.customerConfirmReceipt(
        accessToken: 'token',
        shipmentId: '11111111-1111-1111-1111-111111111111',
        status: 'confirmed',
      );

      expect(result, isNotNull);
      expect(result!.status, 'Completed');
      expect(adapter.detailFetches, 0,
          reason: 'a complete confirm payload needs no refresh');
    });

    test('refreshes the entity when the confirm response is partial', () async {
      final adapter = _ScriptedAdapter(
        onPut: () => {
          'success': true,
          'data': {'id': '11111111-1111-1111-1111-111111111111'},
        },
        onGet: () => {
          'success': true,
          'data': _fullShipmentPayload(),
        },
      );
      final repo = _repoWith(adapter);

      final result = await repo.customerConfirmReceipt(
        accessToken: 'token',
        shipmentId: '11111111-1111-1111-1111-111111111111',
        status: 'confirmed',
      );

      expect(result, isNotNull);
      expect(result!.status, 'Completed');
      expect(adapter.detailFetches, 1);
    });

    test(
        'does not throw when the refresh fails after a committed confirmation',
        () async {
      // The reported bug: confirmation succeeded server-side but the customer
      // saw "Error confirming delivery" because the cosmetic refresh failed.
      final adapter = _ScriptedAdapter(
        onPut: () => {
          'success': true,
          'data': {'id': '11111111-1111-1111-1111-111111111111'},
        },
        onGet: () => {
          'success': false,
          'message': 'Service unavailable',
        },
      );
      final repo = _repoWith(adapter);

      final result = await repo.customerConfirmReceipt(
        accessToken: 'token',
        shipmentId: '11111111-1111-1111-1111-111111111111',
        status: 'confirmed',
      );

      expect(result, isNotNull,
          reason: 'a committed confirmation must not be reported as a failure');
    });

    test(
        'does not throw when the refresh request itself fails after a committed confirmation',
        () async {
      // The exact reported scenario: the PUT committed, then the follow-up
      // detail request dropped. That must never surface as a failed
      // confirmation.
      final adapter = _ScriptedAdapter(
        onPut: () => {
          'success': true,
          'data': {'id': '11111111-1111-1111-1111-111111111111'},
        },
        throwOnGet: DioExceptionType.connectionError,
      );
      final repo = _repoWith(adapter);

      final result = await repo.customerConfirmReceipt(
        accessToken: 'token',
        shipmentId: '11111111-1111-1111-1111-111111111111',
        status: 'confirmed',
      );

      expect(result, isNotNull);
      expect(adapter.detailFetches, 1);
    });

    test('still throws when the confirmation itself is rejected', () async {
      final adapter = _ScriptedAdapter(
        onPut: () => {
          'success': false,
          'message': 'Shipment receipt has already been confirmed',
        },
      );
      final repo = _repoWith(adapter);

      expect(
        () => repo.customerConfirmReceipt(
          accessToken: 'token',
          shipmentId: '11111111-1111-1111-1111-111111111111',
          status: 'confirmed',
        ),
        throwsA(isA<ApiException>()),
      );
    });

    test('still throws when the confirm response has no data at all', () async {
      final adapter = _ScriptedAdapter(
        onPut: () => {
          'success': true,
          'data': null,
        },
      );
      final repo = _repoWith(adapter);

      expect(
        () => repo.customerConfirmReceipt(
          accessToken: 'token',
          shipmentId: '11111111-1111-1111-1111-111111111111',
          status: 'confirmed',
        ),
        throwsA(isA<Exception>()),
      );
    });
  });
}