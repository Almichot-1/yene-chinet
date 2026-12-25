import '../../../core/utils/location_utils.dart';

/// Represents a shipment offer sent to a driver via the matching engine.
class ShipmentOffer {
  final String id;
  final String shipmentId;
  final String driverId;
  final String status; // pending, accepted, rejected, expired, cancelled
  final ShipmentDetails shipment;
  final DateTime createdAt;
  final DateTime? respondedAt;
  final String? tripId;
  final int? distanceMeters;
  final int? etaSeconds;

  const ShipmentOffer({
    required this.id,
    required this.shipmentId,
    required this.driverId,
    required this.status,
    required this.shipment,
    required this.createdAt,
    this.respondedAt,
    this.tripId,
    this.distanceMeters,
    this.etaSeconds,
  });

  /// Matching offer view (design 5.8):
  /// `{ id, orderId, driverId, status (PENDING|ACCEPTED|REJECTED|EXPIRED|CANCELLED),
  ///    priceSantim, distanceToPickupMeters, etaSeconds, expiresAt,
  ///    order: { id, requestNo, pickup{lat,lng,label,...}, dropoff{...},
  ///             routeDistanceKm, cargoType, weightKg, vehicleCategoryCode, scheduleType, pickupSchedule } }`
  /// Mapped onto the old shape the screens use (lower-case status, ETB price).
  factory ShipmentOffer.fromJson(Map<String, dynamic> json) {
    final order = json['order'] is Map ? Map<String, dynamic>.from(json['order'] as Map) : null;
    Map<String, dynamic>? legacyPlace(dynamic p) {
      if (p is! Map) return null;
      final m = Map<String, dynamic>.from(p);
      return {
        ...m,
        'latitude': m['latitude'] ?? m['lat'],
        'longitude': m['longitude'] ?? m['lng'],
      };
    }

    final Map<String, dynamic> shipmentJson = order != null
        ? <String, dynamic>{
            'id': order['id'] ?? json['orderId'],
            'status': (json['status']?.toString() ?? 'PENDING').toLowerCase(),
            'pickup': legacyPlace(order['pickup']),
            'dropoff': legacyPlace(order['dropoff']),
            'cargoType': order['cargoType'],
            'cargoDescription': order['cargoDescription'],
            'weightKg': order['weightKg'],
            'vehicleType': order['vehicleCategoryCode'],
            'scheduleType': order['scheduleType'],
            'pickupTime': order['pickupSchedule'],
            'distanceKm': order['routeDistanceKm'],
            'estimatedPrice': (json['priceSantim'] is num) ? (json['priceSantim'] as num) / 100 : 0,
          }
        : (json['shipment'] is Map
            ? Map<String, dynamic>.from(json['shipment'] as Map)
            : <String, dynamic>{});

    return ShipmentOffer(
      id: json['id']?.toString() ?? '',
      shipmentId: (json['orderId'] ?? json['shipmentId'] ?? shipmentJson['id'])?.toString() ?? '',
      driverId: json['driverId']?.toString() ?? '',
      status: (json['status']?.toString() ?? 'pending').toLowerCase(),
      shipment: ShipmentDetails.fromJson(shipmentJson),
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? '') ?? DateTime.now(),
      respondedAt: DateTime.tryParse(json['respondedAt']?.toString() ?? ''),
      tripId: json['tripId']?.toString(),
      distanceMeters: ((json['distanceToPickupMeters'] ?? json['distanceMeters']) as num?)?.toInt(),
      etaSeconds: (json['etaSeconds'] as num?)?.toInt(),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'shipmentId': shipmentId,
    'driverId': driverId,
    'status': status,
    'shipment': shipment.toJson(),
    'createdAt': createdAt.toIso8601String(),
    'respondedAt': respondedAt?.toIso8601String(),
    'tripId': tripId,
    'distanceMeters': distanceMeters,
    'etaSeconds': etaSeconds,
  };

  bool get isPending => status == 'pending';
  bool get isAccepted => status == 'accepted';
  bool get isRejected => status == 'rejected';
}

class ShipmentDetails {
  final String id;
  final String status;
  final String pickupLocation;
  final String dropoffLocation;
  final double pickupLat;
  final double pickupLng;
  final double dropoffLat;
  final double dropoffLng;
  final String? cargoDescription;
  final String? scheduleType;
  final String? cargoType;
  final List<String> cargoPhotos;
  final double? weightKg;
  final String? vehicleType;
  final double estimatedPrice;
  final String? customerName;
  final String? customerPhone;
  final DateTime? pickupTime;
  final DateTime? deliveryTime;
  final double? distanceKm;
  final double? platformFee;
  final double? vatAmount;
  final Map<String, dynamic>? breakdown;
  final String? vehicleCategoryName;
  // Detailed pickup location fields (from nested 'pickup' object)
  final String? pickupLabel;
  final String? pickupAddressLine1;
  final String? pickupAddressLine2;
  final String? pickupCity;
  final String? pickupRegion;
  // Detailed dropoff location fields (from nested 'dropoff'/'destination' object)
  final String? dropoffLabel;
  final String? dropoffAddressLine1;
  final String? dropoffAddressLine2;
  final String? dropoffCity;
  final String? dropoffRegion;

  const ShipmentDetails({
    required this.id,
    required this.status,
    required this.pickupLocation,
    required this.dropoffLocation,
    required this.pickupLat,
    required this.pickupLng,
    required this.dropoffLat,
    required this.dropoffLng,
    this.cargoDescription,
    this.scheduleType,
    this.cargoType,
    this.cargoPhotos = const [],
    this.weightKg,
    this.vehicleType,
    required this.estimatedPrice,
    this.customerName,
    this.customerPhone,
    this.pickupTime,
    this.deliveryTime,
    this.distanceKm,
    this.platformFee,
    this.vatAmount,
    this.breakdown,
    this.vehicleCategoryName,
    this.pickupLabel,
    this.pickupAddressLine1,
    this.pickupAddressLine2,
    this.pickupCity,
    this.pickupRegion,
    this.dropoffLabel,
    this.dropoffAddressLine1,
    this.dropoffAddressLine2,
    this.dropoffCity,
    this.dropoffRegion,
  });

  /// Composes the most complete pickup address from available detail fields.
  /// Falls back to [pickupLocation] if no detail fields are present.
  String get composedPickupAddress {
    final parts = <String>[];
    if (pickupLabel != null && pickupLabel!.isNotEmpty) parts.add(pickupLabel!);
    if (pickupAddressLine1 != null && pickupAddressLine1!.isNotEmpty) {
      parts.add(pickupAddressLine1!);
    }
    if (pickupAddressLine2 != null && pickupAddressLine2!.isNotEmpty) {
      parts.add(pickupAddressLine2!);
    }
    if (pickupCity != null && pickupCity!.isNotEmpty) parts.add(pickupCity!);
    if (pickupRegion != null && pickupRegion!.isNotEmpty &&
        pickupRegion != pickupCity) {
      parts.add(pickupRegion!);
    }
    return parts.isNotEmpty ? parts.join(', ') : pickupLocation;
  }

  /// Composes the most complete dropoff address from available detail fields.
  /// Falls back to [dropoffLocation] if no detail fields are present.
  String get composedDropoffAddress {
    final parts = <String>[];
    if (dropoffLabel != null && dropoffLabel!.isNotEmpty) parts.add(dropoffLabel!);
    if (dropoffAddressLine1 != null && dropoffAddressLine1!.isNotEmpty) {
      parts.add(dropoffAddressLine1!);
    }
    if (dropoffAddressLine2 != null && dropoffAddressLine2!.isNotEmpty) {
      parts.add(dropoffAddressLine2!);
    }
    if (dropoffCity != null && dropoffCity!.isNotEmpty) parts.add(dropoffCity!);
    if (dropoffRegion != null && dropoffRegion!.isNotEmpty &&
        dropoffRegion != dropoffCity) {
      parts.add(dropoffRegion!);
    }
    return parts.isNotEmpty ? parts.join(', ') : dropoffLocation;
  }

  /// Compact pickup address: label + city only (for job cards).
  String get composedShortPickupAddress {
    final parts = <String>[];
    if (pickupLabel != null && pickupLabel!.isNotEmpty) parts.add(pickupLabel!);
    if (pickupCity != null && pickupCity!.isNotEmpty) parts.add(pickupCity!);
    return parts.isNotEmpty ? parts.join(', ') : pickupLocation;
  }

  /// Compact dropoff address: label + city only (for job cards).
  String get composedShortDropoffAddress {
    final parts = <String>[];
    if (dropoffLabel != null && dropoffLabel!.isNotEmpty) parts.add(dropoffLabel!);
    if (dropoffCity != null && dropoffCity!.isNotEmpty) parts.add(dropoffCity!);
    return parts.isNotEmpty ? parts.join(', ') : dropoffLocation;
  }

  /// Distance from pickup to dropoff, calculated via the Haversine formula
  /// using the stored coordinates. Returns null when coordinates are zero.
  double? get routeDistanceKm =>
      LocationUtils.haversineKm(pickupLat, pickupLng, dropoffLat, dropoffLng);

  /// Distance from the driver's current GPS position to the pickup location.
  ///
  /// Returns `null` when [driverLat] or [driverLng] is `null`, or when
  /// the pickup coordinates are (0, 0).
  double? distanceToPickupKm(double? driverLat, double? driverLng) {
    if (driverLat == null || driverLng == null) return null;
    return LocationUtils.haversineKm(
      driverLat,
      driverLng,
      pickupLat,
      pickupLng,
    );
  }

  factory ShipmentDetails.fromJson(Map<String, dynamic> json) {
    // Support both nested `pickup`, `dropoff` objects and flat fields.
    // The customer API sends `destination` — also check for that key.
    final pickup = json['pickup'] as Map<String, dynamic>?;
    final dropoff = json['dropoff'] as Map<String, dynamic>? ??
        json['destination'] as Map<String, dynamic>?;

    List<String> parsedCargoPhotos = [];
    final rawCargoPhotos = json['cargoPhotos'];
    if (rawCargoPhotos is List) {
      parsedCargoPhotos = rawCargoPhotos
          .map((e) {
            if (e is Map) {
              return (e['imageUrl'] ?? e['url'] ?? '').toString();
            }
            return e.toString();
          })
          .where((url) => url.isNotEmpty)
          .toList();
    }

    return ShipmentDetails(
      id: json['id']?.toString() ?? '',
      status: json['status']?.toString() ?? 'pending',
      pickupLocation: pickup?['address']?.toString() ??
          json['pickupLocation']?.toString() ??
          '',
      dropoffLocation: dropoff?['address']?.toString() ??
          json['dropoffLocation']?.toString() ??
          '',
      pickupLat: (pickup?['latitude'] as num?)?.toDouble() ??
          (json['pickupLat'] as num?)?.toDouble() ??
          0,
      pickupLng: (pickup?['longitude'] as num?)?.toDouble() ??
          (json['pickupLng'] as num?)?.toDouble() ??
          0,
      dropoffLat: (dropoff?['latitude'] as num?)?.toDouble() ??
          (json['dropoffLat'] as num?)?.toDouble() ??
          0,
      dropoffLng: (dropoff?['longitude'] as num?)?.toDouble() ??
          (json['dropoffLng'] as num?)?.toDouble() ??
          0,
      cargoDescription: json['cargoDescription']?.toString() ??
          json['description']?.toString(),
      scheduleType: json['scheduleType']?.toString(),
      cargoType: json['cargoType']?.toString(),
      cargoPhotos: parsedCargoPhotos,
      weightKg: (json['weightKg'] as num?)?.toDouble(),
      vehicleType: json['vehicleType']?.toString(),
      estimatedPrice: (json['estimatedPrice'] as num?)?.toDouble() ?? 0,
      customerName: json['customerName']?.toString() ??
          json['customer']?['fullName']?.toString(),
      customerPhone: json['customerPhone']?.toString() ??
          json['customer']?['phone']?.toString(),
      pickupTime: DateTime.tryParse(json['pickupTime']?.toString() ?? ''),
      deliveryTime: DateTime.tryParse(json['deliveryTime']?.toString() ?? ''),
      distanceKm: (json['distanceKm'] as num?)?.toDouble(),
      platformFee: (json['platformFee'] as num?)?.toDouble(),
      vatAmount: (json['vatAmount'] as num?)?.toDouble(),
      breakdown: json['breakdown'] is Map
          ? Map<String, dynamic>.from(json['breakdown'] as Map)
          : null,
      vehicleCategoryName:
          json['vehicleCategory']?['name']?.toString() ??
          json['vehicleCategory']?['code']?.toString(),
      // Pickup location details
      pickupLabel: pickup?['label']?.toString(),
      pickupAddressLine1: pickup?['addressLine1']?.toString(),
      pickupAddressLine2: pickup?['addressLine2']?.toString(),
      pickupCity: pickup?['city']?.toString(),
      pickupRegion: pickup?['region']?.toString(),
      // Dropoff location details
      dropoffLabel: dropoff?['label']?.toString(),
      dropoffAddressLine1: dropoff?['addressLine1']?.toString(),
      dropoffAddressLine2: dropoff?['addressLine2']?.toString(),
      dropoffCity: dropoff?['city']?.toString(),
      dropoffRegion: dropoff?['region']?.toString(),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'status': status,
    'pickupLocation': pickupLocation,
    'dropoffLocation': dropoffLocation,
    'pickupLat': pickupLat,
    'pickupLng': pickupLng,
    'dropoffLat': dropoffLat,
    'dropoffLng': dropoffLng,
    'cargoDescription': cargoDescription,
    'scheduleType': scheduleType,
    'cargoType': cargoType,
    'cargoPhotos': cargoPhotos,
    'weightKg': weightKg,
    'vehicleType': vehicleType,
    'estimatedPrice': estimatedPrice,
    'customerName': customerName,
    'customerPhone': customerPhone,
    'pickupTime': pickupTime?.toIso8601String(),
    'deliveryTime': deliveryTime?.toIso8601String(),
    'distanceKm': distanceKm,
    'platformFee': platformFee,
    'vatAmount': vatAmount,
    'breakdown': breakdown,
    'vehicleCategoryName': vehicleCategoryName,
    'pickupLabel': pickupLabel,
    'pickupAddressLine1': pickupAddressLine1,
    'pickupAddressLine2': pickupAddressLine2,
    'pickupCity': pickupCity,
    'pickupRegion': pickupRegion,
    'dropoffLabel': dropoffLabel,
    'dropoffAddressLine1': dropoffAddressLine1,
    'dropoffAddressLine2': dropoffAddressLine2,
    'dropoffCity': dropoffCity,
    'dropoffRegion': dropoffRegion,
  };
}

/// Response from the driver-matching offers endpoint.
class OfferListResponse {
  final List<ShipmentOffer> offers;
  final int total;
  final int page;
  final int limit;

  const OfferListResponse({
    required this.offers,
    required this.total,
    required this.page,
    required this.limit,
  });

  /// Accepts `data: [...]` + `meta` (new) and `data: { items, total, ... }` (old).
  factory OfferListResponse.fromJson(Map<String, dynamic> json) {
    final rawData = json['data'];
    final meta = json['meta'] is Map ? Map<String, dynamic>.from(json['meta'] as Map) : null;
    final Map<String, dynamic> data = rawData is Map
        ? Map<String, dynamic>.from(rawData)
        : <String, dynamic>{
            'items': rawData is List ? rawData : const <dynamic>[],
            if (meta != null) ...meta,
          };
    final items = (data['items'] as List<dynamic>? ?? const [])
        .whereType<Map>()
        .map((e) => ShipmentOffer.fromJson(Map<String, dynamic>.from(e)))
        .toList();

    return OfferListResponse(
      offers: items,
      total: (data['total'] as num?)?.toInt() ?? items.length,
      page: (data['page'] as num?)?.toInt() ?? 1,
      limit: (data['limit'] as num?)?.toInt() ?? 20,
    );
  }
}
