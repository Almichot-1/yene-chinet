import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:mobile_customer/core/api_client.dart';
import 'package:mobile_customer/core/token_storage.dart';
import 'package:mobile_customer/features/home/data/shipment_repository.dart';
import 'package:mobile_customer/features/home/models/shipment.dart';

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

/// Adapter that returns a fixed JSON envelope, so the repository's real parsing
/// runs end to end.
class _CannedAdapter implements HttpClientAdapter {
  final Map<String, dynamic> envelope;

  _CannedAdapter(this.envelope);

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    return ResponseBody.fromString(
      jsonEncode(envelope),
      200,
      headers: {
        Headers.contentTypeHeader: [Headers.jsonContentType],
      },
    );
  }
}

ApiShipmentRepository _repoReturning(Map<String, dynamic> envelope) {
  final dio = Dio()..httpClientAdapter = _CannedAdapter(envelope);
  return ApiShipmentRepository(
    ApiClient(baseUrl: 'http://test', storage: _FakeStorage(), dio: dio),
  );
}

/// Shaped like an order row (old `/shipments/my`, now `GET /orders`): trip-scoped fields are
/// nested under `trip`, never at the top level.
Map<String, dynamic> _shipmentPayload({
  Map<String, dynamic>? trip,
  String status = 'in_transit',
}) {
  return {
    'id': 'shipment-1',
    'status': status,
    'createdAt': '2026-09-01T08:00:00.000Z',
    'customerConfirmedAt': null,
    'tripId': null,
    'trip': trip,
  };
}

Future<Shipment> _only(Map<String, dynamic> payload) async {
  final shipments = await _repoReturning({
    'success': true,
    'data': [payload],
    'message': 'ok',
  }).getMyShipments(accessToken: 'token');
  expect(shipments, hasLength(1));
  return shipments.single;
}

void main() {
  group('Shipment trip-scoped parsing', () {
    test('reads deliveryConfirmedAt from the nested trip object', () async {
      // The backend keeps deliveryConfirmedAt on Trip, nested under `trip`.
      // Reading only the JSON top level silently produced null for every
      // shipment, so the confirmation timeline never looked complete.
      final shipment = await _only(
        _shipmentPayload(
          trip: {
            'id': 'trip-9',
            'status': 'delivered',
            'deliveryConfirmedAt': '2026-09-02T10:30:00.000Z',
          },
        ),
      );

      expect(shipment.deliveryConfirmedAt, isNotNull);
      expect(
        shipment.deliveryConfirmedAt!.toUtc().toIso8601String(),
        '2026-09-02T10:30:00.000Z',
      );
    });

    test('reads pickupConfirmedAt from the nested trip object', () async {
      final shipment = await _only(
        _shipmentPayload(
          trip: {
            'id': 'trip-9',
            'status': 'in_transit',
            'pickupConfirmedAt': '2026-09-02T09:00:00.000Z',
          },
        ),
      );

      expect(shipment.pickupConfirmedAt, isNotNull);
    });

    test('still honours a top-level confirmation timestamp', () async {
      // Backwards compatible: whichever shape the endpoint returns must work.
      final payload = _shipmentPayload(
        trip: {'id': 'trip-9', 'status': 'delivered'},
      )..['deliveryConfirmedAt'] = '2026-09-03T09:00:00.000Z';

      final shipment = await _only(payload);
      expect(
        shipment.deliveryConfirmedAt!.toUtc().toIso8601String(),
        '2026-09-03T09:00:00.000Z',
      );
    });

    test('captures the raw trip status alongside the display status', () async {
      final shipment = await _only(
        _shipmentPayload(
          status: 'in_transit',
          trip: {'id': 'trip-9', 'status': 'delivered'},
        ),
      );

      // Display status is the FreightRequest one, title-cased by _formatStatus.
      expect(shipment.status, 'In Transit');
      // The raw trip status is what dispute rules must use.
      expect(shipment.tripStatus, 'delivered');
      expect(shipment.tripId, 'trip-9');
    });

    test('leaves tripStatus null when the shipment has no trip yet', () async {
      final shipment = await _only(_shipmentPayload(status: 'matching'));
      expect(shipment.tripStatus, isNull);
      expect(shipment.tripId, isNull);
      // Without a trip there is no dispute endpoint to call.
      expect(shipment.isDisputable, isFalse);
    });

    test('a delivered trip 3 days ago is not offered as disputable', () async {
      final stale = DateTime.now()
          .subtract(const Duration(days: 3))
          .toUtc()
          .toIso8601String();
      final shipment = await _only(
        _shipmentPayload(
          status: 'in_transit',
          trip: {
            'id': 'trip-9',
            'status': 'delivered',
            'deliveryConfirmedAt': stale,
          },
        ),
      );

      expect(shipment.isDisputable, isFalse);
    });

    test('a delivered trip 1 day ago is offered as disputable', () async {
      final fresh = DateTime.now()
          .subtract(const Duration(days: 1))
          .toUtc()
          .toIso8601String();
      final shipment = await _only(
        _shipmentPayload(
          status: 'in_transit',
          trip: {
            'id': 'trip-9',
            'status': 'delivered',
            'deliveryConfirmedAt': fresh,
          },
        ),
      );

      expect(shipment.isDisputable, isTrue);
    });
  });
}
