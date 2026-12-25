import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import '../../../core/api_client.dart';
import '../../../core/api_exceptions.dart';
import '../../../core/network_error_mapper.dart';
import '../../../shared/utils/idempotency.dart';
import '../../../shared/utils/money.dart';
import '../models/shipment.dart';

abstract class ShipmentRepository {
  Future<List<Shipment>> getActiveShipments({String? accessToken});

  Future<List<Shipment>> getMyShipments({required String accessToken});

  Future<Shipment?> getShipmentDetail({
    required String accessToken,
    required String shipmentId,
  });

  Future<ShipmentCreateResult> createShipment({
    required String accessToken,
    required Map<String, dynamic> payload,
  });

  Future<Shipment?> customerConfirmReceipt({
    required String accessToken,
    required String shipmentId,
    required String status,
  });

  Future<bool> submitRating({
    required String accessToken,
    required String shipmentId,
    required int overallRating,
    required int punctualityRating,
    required int cargoSafetyRating,
    required String? feedback,
  });

  Future<Map<String, dynamic>> startMatching({
    required String accessToken,
    required String shipmentId,
  });

  Future<Map<String, dynamic>> cancelMatching({
    required String accessToken,
    required String shipmentId,
  });

  Future<List<Map<String, dynamic>>> eligibleDrivers({
    required String accessToken,
    required String shipmentId,
  });

  Future<Map<String, dynamic>> selectDriver({
    required String accessToken,
    required String shipmentId,
    required String driverUserId,
  });

  Future<Map<String, dynamic>> getOfferDetail({
    required String accessToken,
    required String offerId,
  });

  Future<Map<String, dynamic>> getPriceEstimate({
    String? accessToken,
    required Map<String, dynamic> payload,
  });

  Future<Map<String, dynamic>> getPricingCatalog();

  Future<Map<String, dynamic>> getPricingQuote({
    required Map<String, dynamic> payload,
  });

  Future<int> getActiveShipmentCount({required String accessToken});

  Future<int> getOnlineDriversCount({required String accessToken});

  Future<int> getPendingInvoiceCount({required String accessToken});

  /// Short-lived signed URL of the contract PDF (`GET /orders/:id/contract`).
  Future<String?> getContractUrl({required String shipmentId});

  /// `POST /orders/:id/confirm-pickup` (customer side of the pickup handover).
  Future<Shipment?> confirmPickup({required String shipmentId});

  /// `POST /orders/:id/retry-match` after NO_DRIVER.
  Future<Map<String, dynamic>> retryMatch({required String shipmentId});

  /// Pre-signed upload for a cargo photo; returns the storage key to send in
  /// `cargoPhotos` (replaces the old ImgBB proxy).
  Future<String> uploadCargoPhoto({
    required List<int> bytes,
    required String contentType,
  });
}

class ShipmentCreateResult {
  final bool success;
  final String? message;
  final String? shipmentId;
  final String? requestNo;
  final double? estimatedPrice;
  final String? currency;
  final Map<String, dynamic>? data;

  const ShipmentCreateResult({
    required this.success,
    this.message,
    this.shipmentId,
    this.requestNo,
    this.estimatedPrice,
    this.currency,
    this.data,
  });
}

class ApiShipmentRepository implements ShipmentRepository {
  final ApiClient _api;

  final _activeCountCache = _TtlCache<int>();
  final _onlineDriversCountCache = _TtlCache<int>();
  Future<int>? _activeCountInFlight;
  Future<int>? _onlineDriversCountInFlight;

  ApiShipmentRepository(this._api);

  @override
  Future<List<Shipment>> getActiveShipments({String? accessToken}) async {
    if (accessToken == null || accessToken.isEmpty) {
      return [];
    }
    try {
      final response = await _api.get<List<Shipment>>(
        '/orders',
        queryParameters: {'status': 'active', 'limit': 100},
        fromJsonListT: (list) => list
            .whereType<Map<String, dynamic>>()
            .map(_shipmentFromApi)
            .toList(),
      );
      return response.data ?? [];
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getActiveShipments');
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) throw Exception(friendlyKey);
      rethrow;
    }
  }

  @override
  Future<List<Shipment>> getMyShipments({required String accessToken}) async {
    try {
      final response = await _api.get<List<Shipment>>(
        '/orders',
        queryParameters: {'limit': 100},
        fromJsonListT: (list) => list
            .whereType<Map<String, dynamic>>()
            .map(_shipmentFromApi)
            .toList(),
      );
      return response.data ?? [];
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getMyShipments');
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) throw Exception(friendlyKey);
      rethrow;
    }
  }

  @override
  Future<Shipment?> getShipmentDetail({
    required String accessToken,
    required String shipmentId,
  }) async {
    try {
      // order + trip in one call (old GET /shipments/:id returned both).
      final response = await _api.get<Map<String, dynamic>>(
        '/orders/$shipmentId/track',
      );
      if (!response.success || response.data == null) return null;
      final body = response.data!;
      final order = body['order'] is Map
          ? Map<String, dynamic>.from(body['order'] as Map)
          : Map<String, dynamic>.from(body);
      final trip = body['trip'] is Map ? Map<String, dynamic>.from(body['trip'] as Map) : null;
      if (trip != null) {
        order['trip'] = trip;
        await _attachProofPhotos(order, trip['id']?.toString());
      }
      return _shipmentFromApi(order);
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getShipmentDetail');
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) throw Exception(friendlyKey);
      rethrow;
    }
  }

  @override
  Future<ShipmentCreateResult> createShipment({
    required String accessToken,
    required Map<String, dynamic> payload,
  }) async {
    try {
      // One Idempotency-Key per create attempt; a retry of the same payload
      // reuses it so a double tap never creates two orders.
      final action = 'create-order:${payload.hashCode}';
      final response = await _api.post<Map<String, dynamic>>(
        '/orders',
        data: _toOrderPayload(payload),
        headers: {'Idempotency-Key': idempotencyKeys.forAction(action)},
      );
      final data = response.data;
      if (response.success) idempotencyKeys.complete(action);
      final legacy = data == null ? null : _withLegacyMoney(data);
      return ShipmentCreateResult(
        success: response.success,
        message: response.message,
        shipmentId: data?['id']?.toString(),
        requestNo: data?['requestNo']?.toString(),
        estimatedPrice: (legacy?['estimatedPrice'] as num?)?.toDouble(),
        currency: data?['currency']?.toString(),
        data: legacy,
      );
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'createShipment');
      return ShipmentCreateResult(
        success: false,
        message: NetworkErrorMapper.keyIfNetwork(e),
      );
    }
  }

  /// Whether [data] carries the fields `_shipmentFromApi` needs to build a
  /// complete [Shipment].
  ///
  /// The previous version of this check looked for `driverName`, which no
  /// shipment view has ever returned, so the completeness test always failed
  /// and every confirmation issued a second detail request. A failure of that
  /// cosmetic refresh was then surfaced to the customer as a failed
  /// confirmation, even though the server had already committed it.
  bool _isCompleteShipmentPayload(Map<String, dynamic> data) =>
      data.containsKey('id') &&
      data.containsKey('status') &&
      (data.containsKey('totalSantim') || data.containsKey('estimatedPrice')) &&
      data.containsKey('pickup') &&
      data.containsKey('destination');

  @override
  Future<Shipment?> customerConfirmReceipt({
    required String accessToken,
    required String shipmentId,
    required String status,
  }) async {
    try {
      // Old PUT /shipments/:id/customer-confirm -> confirm the delivery handover.
      final response = await _api.post<Map<String, dynamic>>(
        '/orders/$shipmentId/confirm-delivery',
        data: <String, dynamic>{},
      );

      if (!response.success) {
        throw ApiException(message: response.message ?? 'API returned error');
      }

      final data = response.data;
      if (data == null) throw Exception('Missing data in response');

      if (_isCompleteShipmentPayload(data)) {
        return _shipmentFromApi(data);
      }

      // Partial payload: refresh for the full entity, but never let that
      // cosmetic step turn a committed confirmation into a reported failure.
      try {
        final full = await getShipmentDetail(
          accessToken: accessToken,
          shipmentId: shipmentId,
        );
        if (full != null) return full;
      } catch (e) {
        NetworkErrorMapper.debugLog(e, 'customerConfirmReceipt:refresh');
      }

      return _shipmentFromApi(data);
    } catch (e) {
      if (kDebugMode) {
        debugPrint('ShipmentRepository.customerConfirmReceipt failed: $e');
      }
      rethrow;
    }
  }

  @override
  Future<bool> submitRating({
    required String accessToken,
    required String shipmentId,
    required int overallRating,
    required int punctualityRating,
    required int cargoSafetyRating,
    required String? feedback,
  }) async {
    try {
      // Reviews live in trip-service and are keyed by trip (design 5.9).
      final tripId = await _tripIdForOrder(shipmentId);
      if (tripId == null) {
        throw const ApiException(message: 'This shipment has no trip to rate yet.');
      }
      final body = <String, dynamic>{
        'tripId': tripId,
        'rating': overallRating,
        'punctualityRating': punctualityRating,
        'cargoSafetyRating': cargoSafetyRating,
      };
      if (feedback != null && feedback.isNotEmpty) {
        body['comment'] = feedback;
      }

      final response = await _api.post<Map<String, dynamic>>(
        '/reviews',
        data: body,
      );

      if (!response.success) {
        throw ApiException(message: response.message ?? 'API returned error');
      }
      return true;
    } catch (e) {
      if (kDebugMode) {
        debugPrint('ShipmentRepository.submitRating failed: $e');
      }
      rethrow;
    }
  }

  @override
  Future<Map<String, dynamic>> startMatching({
    required String accessToken,
    required String shipmentId,
  }) async {
    // Matching now starts automatically when payment succeeds (design 6.5).
    // This only reads the order state: "halted" when payment is not confirmed
    // yet, otherwise "started" with the order status. For NO_DRIVER it asks
    // order-service to search again.
    final response = await _api.get<Map<String, dynamic>>('/orders/$shipmentId');
    final order = response.data ?? <String, dynamic>{};
    var status = order['status']?.toString() ?? '';
    if (status == 'NO_DRIVER') {
      final retried = await retryMatch(shipmentId: shipmentId);
      status = retried['status']?.toString() ?? 'SEARCHING';
    }
    const notPaid = {'DRAFT', 'QUOTED', 'AWAITING_PAYMENT', 'CANCELLED'};
    return {
      'outcome': notPaid.contains(status) ? 'halted' : 'started',
      'status': Shipment.displayStatus(status, order['scheduleType']?.toString()).toLowerCase(),
      'rawStatus': status,
    };
  }

  @override
  Future<Map<String, dynamic>> cancelMatching({
    required String accessToken,
    required String shipmentId,
  }) async {
    final response = await _api.post<Map<String, dynamic>>(
      '/orders/$shipmentId/cancel',
      data: {'reason': 'Cancelled by customer'},
    );
    if (!response.success) {
      throw ApiException(
        message: response.message ?? 'Failed to cancel matching',
      );
    }
    final order = response.data ?? <String, dynamic>{};
    // Old screens read data.refund.outcome == 'refund_pending' to tell the
    // customer the refund is on its way (paid order -> REFUND_PENDING).
    final status = order['status']?.toString() ?? '';
    return {
      ...order,
      'refund': {
        'outcome': status == 'REFUND_PENDING' ? 'refund_pending' : (status == 'REFUNDED' ? 'refunded' : 'none'),
      },
    };
  }

  @override
  Future<List<Map<String, dynamic>>> eligibleDrivers({
    required String accessToken,
    required String shipmentId,
  }) async {
    final response = await _api.get<List<dynamic>>(
      '/offers/orders/$shipmentId/eligible-drivers',
    );
    if (!response.success) {
      throw ApiException(
        message: response.message ?? 'Failed to fetch eligible drivers',
      );
    }
    final data = response.data;
    if (data != null) {
      return data.whereType<Map<String, dynamic>>().toList();
    }
    throw Exception('Unexpected response format: expected data to be a list');
  }

  @override
  Future<Map<String, dynamic>> selectDriver({
    required String accessToken,
    required String shipmentId,
    required String driverUserId,
  }) async {
    final response = await _api.post<Map<String, dynamic>>(
      '/offers/orders/$shipmentId/select-driver',
      data: {'driverUserId': driverUserId},
    );
    if (!response.success) {
      throw ApiException(
        message: response.message ?? 'Failed to select driver',
      );
    }
    return response.data ?? {};
  }

  @override
  Future<Map<String, dynamic>> getOfferDetail({
    required String accessToken,
    required String offerId,
  }) async {
    final response = await _api.get<Map<String, dynamic>>(
      '/offers/$offerId',
    );
    if (!response.success) {
      throw ApiException(
        message: response.message ?? 'Failed to get offer detail',
      );
    }
    final offer = response.data ?? <String, dynamic>{};
    // Offer statuses are UPPER_CASE now (PENDING, ACCEPTED, REJECTED, EXPIRED,
    // CANCELLED); the screens compare the old lower-case values.
    final raw = offer['status']?.toString() ?? '';
    final legacy = switch (raw.toUpperCase()) {
      'PENDING' => 'sent',
      'CANCELLED' => 'withdrawn',
      _ => raw.toLowerCase(),
    };
    return {...offer, 'status': legacy, 'rawStatus': raw};
  }

  @override
  Future<Map<String, dynamic>> getPriceEstimate({
    String? accessToken,
    required Map<String, dynamic> payload,
  }) async {
    // Old POST /shipments/estimate-price -> POST /quotes with weight/volume only.
    final response = await _api.post<Map<String, dynamic>>(
      '/quotes',
      data: payload,
    );
    if (!response.success) {
      throw ApiException(
        message: response.message ?? 'Failed to estimate price',
      );
    }
    final quote = normalizeQuote(response.data ?? <String, dynamic>{});
    // Old estimate shape: estimatedPrice (freight), serviceFee, vat, totalPrice.
    return {
      ...quote,
      'estimatedPrice': quote['subtotal'],
      'serviceFee': quote['platformFee'],
      'vatAmount': quote['vat'],
      'totalPrice': quote['total'],
    };
  }

  @override
  Future<Map<String, dynamic>> getPricingCatalog() async {
    try {
      final response = await _api.get<Map<String, dynamic>>('/pricing/catalog');
      if (!response.success) {
        throw ApiException(message: response.message ?? 'Failed to fetch pricing catalog');
      }
      return response.data ?? {};
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getPricingCatalog');
      rethrow;
    }
  }

  @override
  Future<Map<String, dynamic>> getPricingQuote({
    required Map<String, dynamic> payload,
  }) async {
    try {
      final body = Map<String, dynamic>.from(payload);
      // ETB discount from the old screens -> santim.
      final discount = body.remove('discount');
      if (discount is num) body['discountSantim'] = etbToSantim(discount);
      final response = await _api.post<Map<String, dynamic>>(
        '/quotes',
        data: body,
      );
      if (!response.success) {
        throw ApiException(message: response.message ?? 'Failed to quote price');
      }
      return normalizeQuote(response.data ?? <String, dynamic>{});
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getPricingQuote');
      rethrow;
    }
  }
  @override
  Future<int> getActiveShipmentCount({required String accessToken}) async {
    if (_activeCountCache.isFresh) return _activeCountCache.value!;
    final inFlight = _activeCountInFlight;
    if (inFlight != null) return inFlight;
    final future = _fetchActiveShipmentCount();
    _activeCountInFlight = future;
    try {
      return await future;
    } finally {
      if (identical(_activeCountInFlight, future)) {
        _activeCountInFlight = null;
      }
    }
  }

  Future<int> _fetchActiveShipmentCount() async {
    try {
      final response = await _api.get<Map<String, dynamic>>(
        '/orders/active-count',
      );
      final count = (response.data?['count'] as num?)?.toInt() ?? 0;
      _activeCountCache.store(count);
      return count;
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getActiveShipmentCount');
      final stale = _activeCountCache.value;
      if (stale != null) return stale;
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) throw Exception(friendlyKey);
      rethrow;
    }
  }

  @override
  Future<int> getOnlineDriversCount({required String accessToken}) async {
    if (_onlineDriversCountCache.isFresh) {
      return _onlineDriversCountCache.value!;
    }
    final inFlight = _onlineDriversCountInFlight;
    if (inFlight != null) return inFlight;
    final future = _fetchOnlineDriversCount();
    _onlineDriversCountInFlight = future;
    try {
      return await future;
    } finally {
      if (identical(_onlineDriversCountInFlight, future)) {
        _onlineDriversCountInFlight = null;
      }
    }
  }

  Future<int> _fetchOnlineDriversCount() async {
    try {
      final response = await _api.get<Map<String, dynamic>>(
        '/drivers/online-count',
      );
      final count = (response.data?['count'] as num?)?.toInt() ?? 0;
      _onlineDriversCountCache.store(count);
      return count;
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getOnlineDriversCount');
      final stale = _onlineDriversCountCache.value;
      if (stale != null) return stale;
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) throw Exception(friendlyKey);
      rethrow;
    }
  }

  @override
  Future<int> getPendingInvoiceCount({required String accessToken}) async {
    try {
      final response = await _api.get<Map<String, dynamic>>(
        '/payments/pending-count',
      );
      return (response.data?['count'] as num?)?.toInt() ?? 0;
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getPendingInvoiceCount');
      final friendlyKey = NetworkErrorMapper.keyIfNetwork(e);
      if (friendlyKey != null) throw Exception(friendlyKey);
      rethrow;
    }
  }


  // ---------------------------------------------------------------
  // New endpoints (order / trip / storage) used by the screens
  // ---------------------------------------------------------------

  @override
  Future<String?> getContractUrl({required String shipmentId}) async {
    final response = await _api.get<Map<String, dynamic>>('/orders/$shipmentId/contract');
    return response.data?['url']?.toString();
  }

  @override
  Future<Shipment?> confirmPickup({required String shipmentId}) async {
    final response = await _api.post<Map<String, dynamic>>(
      '/orders/$shipmentId/confirm-pickup',
      data: <String, dynamic>{},
    );
    final data = response.data;
    if (data == null) return null;
    return _isCompleteShipmentPayload(data) ? _shipmentFromApi(data) : null;
  }

  @override
  Future<Map<String, dynamic>> retryMatch({required String shipmentId}) async {
    final response = await _api.post<Map<String, dynamic>>('/orders/$shipmentId/retry-match');
    return response.data ?? <String, dynamic>{};
  }

  @override
  Future<String> uploadCargoPhoto({
    required List<int> bytes,
    required String contentType,
  }) async {
    final presign = await _api.post<Map<String, dynamic>>(
      '/orders/photos/upload-url',
      data: {'contentType': contentType, 'sizeBytes': bytes.length},
    );
    final data = presign.data ?? <String, dynamic>{};
    final uploadUrl = data['uploadUrl']?.toString();
    final key = data['key']?.toString() ?? data['fileId']?.toString();
    if (uploadUrl == null || key == null) {
      throw const ApiException(message: 'Upload could not be prepared');
    }
    final headers = <String, String>{'Content-Type': contentType};
    final extra = data['headers'];
    if (extra is Map) {
      extra.forEach((k, v) => headers[k.toString()] = v.toString());
    }
    final put = await http.put(Uri.parse(uploadUrl), headers: headers, body: bytes);
    if (put.statusCode < 200 || put.statusCode >= 300) {
      throw ApiException(message: 'Upload failed (${put.statusCode})', statusCode: put.statusCode);
    }
    return key;
  }

  Future<String?> _tripIdForOrder(String orderId) async {
    try {
      final response = await _api.get<Map<String, dynamic>>('/orders/$orderId');
      final tripId = response.data?['tripId']?.toString();
      if (tripId != null && tripId.isNotEmpty) return tripId;
      final trip = await _api.get<Map<String, dynamic>>('/trips/by-order/$orderId');
      return trip.data?['id']?.toString();
    } catch (e) {
      NetworkErrorMapper.debugLog(e, '_tripIdForOrder');
      return null;
    }
  }

  /// Adds pickup/delivery proof photo URLs (signed) from trip-service.
  Future<void> _attachProofPhotos(Map<String, dynamic> order, String? tripId) async {
    if (tripId == null || tripId.isEmpty) return;
    try {
      final res = await _api.get<Map<String, dynamic>>('/trips/$tripId/photos');
      final data = res.data ?? <String, dynamic>{};
      List<String> urls(String key) => (data[key] is List ? data[key] as List : const [])
          .whereType<Map>()
          .map((p) => (p['url'] ?? p['imageUrl'] ?? '').toString())
          .where((u) => u.isNotEmpty)
          .toList();
      order['pickupPhotoUrls'] = urls('pickup');
      order['deliveryPhotoUrls'] = urls('delivery');
      final sig = urls('signature');
      if (sig.isNotEmpty) order['deliveryDocumentUrl'] = sig.first;
    } catch (e) {
      NetworkErrorMapper.debugLog(e, '_attachProofPhotos');
    }
  }

  /// Old create payload -> order-service create body (design 5.7). Extra keys
  /// are accepted by the server; ETB discount becomes santim.
  Map<String, dynamic> _toOrderPayload(Map<String, dynamic> payload) {
    final body = Map<String, dynamic>.from(payload);
    final discount = body.remove('discount');
    if (discount is num) body['discountSantim'] = etbToSantim(discount);
    // order-service requires positive numbers when present.
    for (final k in ['weightKg', 'volumeM3']) {
      final v = body[k];
      if (v is num && v <= 0) body.remove(k);
    }
    return body;
  }

  /// Adds the old ETB money keys (estimatedPrice, totalPrice, serviceFee,
  /// vatAmount) next to the new santim fields so existing screens keep working.
  Map<String, dynamic> _withLegacyMoney(Map<String, dynamic> json) {
    final out = Map<String, dynamic>.from(json);
    final subtotal = etbField(json, 'subtotal');
    final total = etbField(json, 'total');
    if (subtotal != null) out['estimatedPrice'] = subtotal;
    if (total != null) out['totalPrice'] = total;
    final fee = etbField(json, 'platformFee');
    if (fee != null) out['serviceFee'] = fee;
    final vat = etbField(json, 'vat');
    if (vat != null) out['vatAmount'] = vat;
    return out;
  }

  Shipment _shipmentFromApi(Map<String, dynamic> rawJson) {
    final json = _withLegacyMoney(rawJson);
    if (json['contractAvailable'] == true && json['contractPdfUrl'] == null) {
      // Opened through GET /orders/:id/contract (signed URL), see contractMarker.
      json['contractPdfUrl'] = '$contractMarkerPrefix${json['id']}';
    }
    return _legacyShipmentFromApi(json);
  }

  Shipment _legacyShipmentFromApi(Map<String, dynamic> json) {
    final pickup = json['pickup'] as Map<String, dynamic>?;
    final destination = json['destination'] as Map<String, dynamic>?;
    final estimatedPrice = json['estimatedPrice'];
    final currency = json['currency']?.toString() ?? 'ETB';
    final status = json['status']?.toString() ?? 'pending';
    final createdAt =
        DateTime.tryParse(json['createdAt']?.toString() ?? '') ??
        DateTime.now();
    final scheduleType = json['scheduleType']?.toString();
    final scheduledAt = DateTime.tryParse(
      json['scheduledAt']?.toString() ?? '',
    )?.toLocal();
    final pickupWindowEnd = DateTime.tryParse(
      json['pickupWindowEnd']?.toString() ?? '',
    )?.toLocal();
    final pickupSchedule = DateTime.tryParse(
      json['pickupSchedule']?.toString() ?? '',
    )?.toLocal();

    final pickupLat = (pickup?['latitude'] as num?)?.toDouble();
    final pickupLng = (pickup?['longitude'] as num?)?.toDouble();
    final destinationLat = (destination?['latitude'] as num?)?.toDouble();
    final destinationLng = (destination?['longitude'] as num?)?.toDouble();

    final pickupLabel = pickup?['label']?.toString() ?? 'Pickup location';
    final pickupAddress = _composeAddress(pickup);
    final destinationLabel =
        destination?['label']?.toString() ?? 'Destination location';
    final destinationAddress = _composeAddress(destination);
    final totalPrice = json['totalPrice'];
    final totalValue = totalPrice is num
        ? totalPrice.toDouble()
        : double.tryParse(totalPrice?.toString() ?? '');
    final amountValue = estimatedPrice is num
        ? estimatedPrice.toDouble()
        : double.tryParse(estimatedPrice?.toString() ?? '') ?? 0.0;

    final pickupPhotoUrls =
        (json['pickupPhotoUrls'] as List?)?.map((e) => e.toString()).toList() ??
        [];
    final pickupDocumentUrl = json['pickupDocumentUrl']?.toString();
    final tripObj = json['trip'] as Map<String, dynamic>?;
    // pickup/delivery confirmation live on the Trip, so the backend nests them
    // under `trip`. Read the top level first and fall back to the nested object
    // so this keeps working whichever shape the endpoint returns. Reading only
    // the top level silently yielded null for every shipment, which made the
    // confirmation timeline permanently look incomplete.
    DateTime? readTripDate(String key) =>
        DateTime.tryParse(json[key]?.toString() ?? '') ??
        DateTime.tryParse(tripObj?[key]?.toString() ?? '');
    final pickupConfirmedAt = readTripDate('pickupConfirmedAt');
    final deliveryPhotoUrls =
        (json['deliveryPhotoUrls'] as List?)
            ?.map((e) => e.toString())
            .toList() ??
        [];
    final deliveryDocumentUrl = json['deliveryDocumentUrl']?.toString();
    final deliveryConfirmedAt = readTripDate('deliveryConfirmedAt');
    final customerConfirmedAt = DateTime.tryParse(
      json['customerConfirmedAt']?.toString() ?? '',
    );

    final contractPdfUrl = json['contractPdfUrl']?.toString();

    final driverObj = json['driver'] as Map<String, dynamic>?;

    final driverRatingRaw = driverObj?['ratingAvg'] ?? json['driverRating'];
    final driverRating = driverRatingRaw is num
        ? driverRatingRaw.toDouble()
        : double.tryParse(driverRatingRaw?.toString() ?? '') ?? 0.0;
    final driverName =
        json['driverName']?.toString() ??
        driverObj?['fullName']?.toString() ??
        'Unassigned';
    final driverPhone =
        json['driverPhone']?.toString() ?? driverObj?['phone']?.toString();

    final vehicleObj = json['vehicle'] as Map<String, dynamic>?;
    final vehiclePlateNumber = vehicleObj?['plateNumber']?.toString();
    final vehicleType = vehicleObj?['vehicleType']?.toString();
    final vehicleBrand = vehicleObj?['brand']?.toString();
    final vehicleModel = vehicleObj?['model']?.toString();

    return Shipment(
      id:
          json['id']?.toString() ??
          '', // UUID for API calls; requestNo is separate
      origin: pickupAddress.isNotEmpty ? pickupAddress : pickupLabel,
      destination: destinationAddress.isNotEmpty
          ? destinationAddress
          : destinationLabel,
      status: _formatStatus(status, scheduleType),
      date: createdAt,
      driverName: driverName,
      truckType: json['truckType']?.toString() ?? 'N/A',
      driverRating: driverRating,
      amount: '${_formatAmount(totalValue ?? amountValue)} $currency',
      cargoType: json['cargoType']?.toString(),
      weight: json['weightKg']?.toString(),
      loadDescription: json['cargoDescription']?.toString(),
      driverPhone: driverPhone,
      vehiclePlateNumber: vehiclePlateNumber,
      vehicleType: vehicleType,
      vehicleBrand: vehicleBrand,
      vehicleModel: vehicleModel,
      pickupPhotoUrls: pickupPhotoUrls,
      pickupDocumentUrl: pickupDocumentUrl,
      pickupConfirmedAt: pickupConfirmedAt,
      deliveryPhotoUrls: deliveryPhotoUrls,
      deliveryDocumentUrl: deliveryDocumentUrl,
      deliveryConfirmedAt: deliveryConfirmedAt,
      customerConfirmedAt: customerConfirmedAt,
      pickupLat: pickupLat,
      pickupLng: pickupLng,
      destinationLat: destinationLat,
      destinationLng: destinationLng,
      tripId: json['tripId']?.toString() ?? tripObj?['id']?.toString(),
      tripStatus: tripObj?['status']?.toString(),
      scheduleType: scheduleType,
      pickupSchedule: pickupSchedule,
      scheduledAt: scheduledAt,
      pickupWindowEnd: pickupWindowEnd,
      contractPdfUrl: contractPdfUrl,
    );
  }

  String _composeAddress(Map<String, dynamic>? location) {
    if (location == null) return '';
    final label = location['label']?.toString().trim() ?? '';
    final city = location['city']?.toString().trim() ?? '';

    if (label.isNotEmpty && label != 'null') {
      if (city.isNotEmpty && city != 'null') {
        return '$label • $city';
      }
      return label;
    }

    final parts = <String>[
      location['addressLine1']?.toString() ?? '',
      location['addressLine2']?.toString() ?? '',
      city,
      location['region']?.toString() ?? '',
    ].where((part) => part.trim().isNotEmpty && part != 'null').toList();
    return parts.join(', ');
  }

  /// Order statuses (design 7.2) -> the display labels the screens use.
  String _formatStatus(String status, [String? scheduleType]) =>
      Shipment.displayStatus(status, scheduleType);

  String _formatAmount(double value) {
    final parts = value.toStringAsFixed(2).split('.');
    final intPart = parts[0];
    final decPart = parts[1];
    final buffer = StringBuffer();
    for (var i = 0; i < intPart.length; i++) {
      final remaining = intPart.length - i;
      buffer.write(intPart[i]);
      if (remaining > 1 && remaining % 3 == 1) {
        buffer.write(',');
      }
    }
    buffer.write('.');
    buffer.write(decPart);
    return buffer.toString();
  }
}

/// `contractPdfUrl` value meaning "fetch a signed URL from
/// GET /orders/:id/contract" (the old public /contracts path is gone).
const String contractMarkerPrefix = 'order-contract:';

/// Converts a `POST /quotes` result (integer santim, design 8.1) into the
/// ETB-keyed estimate map the price screens were built on:
/// breakdown.{base,distance,items[].lineTotal/appliedRate,services,adjustments,
/// seasonal,discounts,subtotal,vat,platformFee,total} plus the same keys at the top.
Map<String, dynamic> normalizeQuote(Map<String, dynamic> quote) {
  final b = quote['breakdown'] is Map
      ? Map<String, dynamic>.from(quote['breakdown'] as Map)
      : <String, dynamic>{};
  final items = (b['items'] is List ? b['items'] as List : const [])
      .whereType<Map>()
      .map((raw) {
        final i = Map<String, dynamic>.from(raw);
        return {
          ...i,
          'lineTotal': etbField(i, 'lineTotal'),
          'appliedRate': etbField(i, 'appliedRate'),
        };
      })
      .toList();
  final legacy = <String, dynamic>{
    'base': etbField(b, 'base'),
    'distance': etbField(b, 'distance'),
    'items': items,
    'itemsTotal': etbField(b, 'items') ?? santimToEtb((b['itemsSantim'] as num?) ?? 0),
    'services': etbField(b, 'services'),
    'adjustments': etbField(b, 'adjustments'),
    'seasonal': etbField(b, 'seasonal'),
    'discounts': etbField(b, 'discounts'),
    'subtotal': etbField(b, 'subtotal'),
    'minimumApplied': b['minimumApplied'] == true,
    'vat': etbField(b, 'vat'),
    'platformFee': etbField(b, 'platformFee'),
    'rounding': etbField(b, 'rounding'),
    'total': etbField(b, 'total'),
  };
  return {
    ...quote,
    ...legacy,
    'breakdown': {...b, ...legacy},
    'currency': quote['currency'] ?? 'ETB',
  };
}

final shipmentRepositoryProvider = Provider<ShipmentRepository>((ref) {
  return ApiShipmentRepository(ref.watch(apiClientProvider));
});

/// Small in-memory TTL cache used to avoid refetching volatile home-screen
/// counters (active shipments, online drivers) on every rebuild. Falls back to
/// the last known value when the network is unavailable.
class _TtlCache<T> {
  final Duration ttl;
  T? _value;
  DateTime? _storedAt;

  _TtlCache({this.ttl = const Duration(seconds: 15)});

  bool get isFresh =>
      _value != null &&
      _storedAt != null &&
      DateTime.now().difference(_storedAt!) < ttl;

  T? get value => _value;

  void store(T value) {
    _value = value;
    _storedAt = DateTime.now();
  }
}
