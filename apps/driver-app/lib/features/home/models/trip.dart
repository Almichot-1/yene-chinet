import 'dart:convert';

/// Represents a trip assigned to a driver.
///
/// Trip and Tracking (design 5.9) uses the statuses ASSIGNED, DRIVER_EN_ROUTE,
/// ARRIVED_PICKUP, PICKED_UP, IN_TRANSIT, ARRIVED_DROPOFF, DELIVERED, CANCELLED,
/// FAILED. [designStatus] keeps that raw value; [status] is the screen-level
/// value the UI switches on (see [legacyStatus] for the mapping).
class Trip {
  final String id;
  final String shipmentId;
  final String driverId;
  final String status;
  final String designStatus;
  final bool awaitingPickupConfirmation;
  final bool awaitingDeliveryConfirmation;
  final bool deliveryProofSubmitted;
  final String pickupAddress;
  final String dropoffAddress;
  final double pickupLat;
  final double pickupLng;
  final double dropoffLat;
  final double dropoffLng;
  final String? cargoDescription;
  final String? cargoType;
  final double? weightKg;
  final String? vehicleType;
  final List<String> cargoPhotos;
  // Structured address fields (parsed from nested `pickup`/`dropoff` objects)
  final String? pickupLabel;
  final String? pickupAddressLine1;
  final String? pickupAddressLine2;
  final String? pickupCity;
  final String? pickupRegion;
  final String? dropoffLabel;
  final String? dropoffAddressLine1;
  final String? dropoffAddressLine2;
  final String? dropoffCity;
  final String? dropoffRegion;
  final double estimatedPrice;
  final double? distanceKm;
  final String? customerName;
  final String? customerPhone;
  final String? customerPhotoUrl;
  final DateTime createdAt;
  final DateTime? startedAt;
  final DateTime? completedAt;
  final String? pickupPhotoUrl;
  final String? dropoffPhotoUrl;
  final String? signatureUrl;
  final String? contractUrl;
  final DateTime? pickupConfirmedAt;
  final DateTime? deliveryConfirmedAt;
  final List<Map<String, dynamic>> trackingPoints;
  final bool customerConfirmed;
  final DateTime? scheduledPickupAt;
  final DateTime? customerConfirmedAt;
  final String? scheduleType;
  final DateTime? scheduledAt;

  const Trip({
    required this.id,
    required this.shipmentId,
    required this.driverId,
    required this.status,
    this.designStatus = '',
    this.awaitingPickupConfirmation = false,
    this.awaitingDeliveryConfirmation = false,
    this.deliveryProofSubmitted = false,
    required this.pickupAddress,
    required this.dropoffAddress,
    required this.pickupLat,
    required this.pickupLng,
    required this.dropoffLat,
    required this.dropoffLng,
    this.cargoDescription,
    this.cargoType,
    this.weightKg,
    this.vehicleType,
    this.cargoPhotos = const [],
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
    required this.estimatedPrice,
    this.distanceKm,
    this.customerName,
    this.customerPhone,
    this.customerPhotoUrl,
    required this.createdAt,
    this.startedAt,
    this.completedAt,
    this.pickupPhotoUrl,
    this.dropoffPhotoUrl,
    this.signatureUrl,
    this.contractUrl,
    this.pickupConfirmedAt,
    this.deliveryConfirmedAt,
    this.trackingPoints = const [],
    this.customerConfirmed = false,
    this.customerConfirmedAt,
    this.scheduleType,
    this.scheduledAt,
    this.scheduledPickupAt,
  });

  /// Design status -> screen status.
  ///   ASSIGNED (scheduled, not started) -> scheduled
  ///   ASSIGNED -> assigned, DRIVER_EN_ROUTE -> driver_arriving,
  ///   ARRIVED_PICKUP -> arrived_at_pickup, PICKED_UP -> cargo_picked,
  ///   IN_TRANSIT -> in_transit, ARRIVED_DROPOFF -> arrived_at_dropoff,
  ///   DELIVERED -> delivered, CANCELLED -> cancelled, FAILED -> failed.
  /// Lower-case (old) values pass through unchanged.
  static String legacyStatus(String raw, {String? scheduleType, String? startedAt}) {
    switch (raw) {
      case 'ASSIGNED':
        final notStarted = startedAt == null || startedAt.isEmpty || startedAt == 'null';
        return (scheduleType == 'scheduled' && notStarted) ? 'scheduled' : 'assigned';
      case 'DRIVER_EN_ROUTE':
        return 'driver_arriving';
      case 'ARRIVED_PICKUP':
        return 'arrived_at_pickup';
      case 'PICKED_UP':
        return 'cargo_picked';
      case 'IN_TRANSIT':
        return 'in_transit';
      case 'ARRIVED_DROPOFF':
        return 'arrived_at_dropoff';
      case 'DELIVERED':
        return 'delivered';
      case 'CANCELLED':
        return 'cancelled';
      case 'FAILED':
        return 'failed';
      default:
        return raw;
    }
  }

  /// Screen status -> design status (used for list filters and actions).
  static String designStatusFor(String legacy) {
    switch (legacy) {
      case 'scheduled':
      case 'assigned':
        return 'ASSIGNED';
      case 'driver_arriving':
        return 'DRIVER_EN_ROUTE';
      case 'arrived_at_pickup':
        return 'ARRIVED_PICKUP';
      case 'cargo_picked':
        return 'PICKED_UP';
      case 'in_transit':
        return 'IN_TRANSIT';
      case 'arrived_at_dropoff':
        return 'ARRIVED_DROPOFF';
      case 'delivered':
      case 'completed':
        return 'DELIVERED';
      case 'cancelled':
        return 'CANCELLED';
      case 'failed':
        return 'FAILED';
      default:
        return legacy.toUpperCase();
    }
  }

  factory Trip.fromJson(Map<String, dynamic> json) {
    // Support both flat fields and nested `shipment`/`pickup`/`dropoff` objects
    final shipment = json['shipment'] as Map<String, dynamic>?;
    final pickup = json['pickup'] as Map<String, dynamic>?;
    final dropoff = json['dropoff'] as Map<String, dynamic>?;

    final scheduledPickupAt = DateTime.tryParse(
      json['scheduledPickupAt']?.toString() ?? '',
    );

    List<String> parsedCargoPhotos = [];
    final rawCargoPhotos = json['cargoPhotos'] ?? shipment?['cargoPhotos'];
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

    List<Map<String, dynamic>> points = [];
    final rawPoints = json['trackingPoints'] ?? json['tracking'];
    if (rawPoints is List) {
      points = rawPoints
          .map((e) => e is Map<String, dynamic> ? e : <String, dynamic>{})
          .toList();
    } else if (rawPoints is String) {
      try {
        final decoded = jsonDecode(rawPoints);
        if (decoded is List) {
          points = decoded
              .map((e) => e is Map<String, dynamic> ? e : <String, dynamic>{})
              .toList();
        }
      } catch (_) {}
    }

    return Trip(
      id: json['id']?.toString() ?? '',
      shipmentId: json['shipmentId']?.toString() ??
          shipment?['id']?.toString() ??
          '',
      driverId: json['driverId']?.toString() ?? '',
      status: legacyStatus(
        json['status']?.toString() ?? 'pending',
        scheduleType: json['scheduleType']?.toString(),
        startedAt: json['startedAt']?.toString(),
      ),
      designStatus: json['status']?.toString() ?? '',
      awaitingPickupConfirmation: json['awaitingPickupConfirmation'] == true,
      awaitingDeliveryConfirmation: json['awaitingDeliveryConfirmation'] == true,
      deliveryProofSubmitted: json['deliveryProofAt'] != null,
      pickupAddress: pickup?['address']?.toString() ??
          json['pickupAddress']?.toString() ??
          json['pickupLocation']?.toString() ??
          '',
      dropoffAddress: dropoff?['address']?.toString() ??
          json['dropoffAddress']?.toString() ??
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
          shipment?['cargoDescription']?.toString(),
      cargoType: json['cargoType']?.toString() ??
          shipment?['cargoType']?.toString(),
      weightKg: (json['weightKg'] as num?)?.toDouble() ??
          (shipment?['weightKg'] as num?)?.toDouble(),
      cargoPhotos: parsedCargoPhotos,
      pickupLabel: pickup?['label']?.toString() ?? json['pickupLabel']?.toString(),
      pickupAddressLine1: pickup?['addressLine1']?.toString() ?? json['pickupAddressLine1']?.toString(),
      pickupAddressLine2: pickup?['addressLine2']?.toString() ?? json['pickupAddressLine2']?.toString(),
      pickupCity: pickup?['city']?.toString() ?? json['pickupCity']?.toString(),
      pickupRegion: pickup?['region']?.toString() ?? json['pickupRegion']?.toString(),
      dropoffLabel: dropoff?['label']?.toString() ?? json['dropoffLabel']?.toString(),
      dropoffAddressLine1: dropoff?['addressLine1']?.toString() ?? json['dropoffAddressLine1']?.toString(),
      dropoffAddressLine2: dropoff?['addressLine2']?.toString() ?? json['dropoffAddressLine2']?.toString(),
      dropoffCity: dropoff?['city']?.toString() ?? json['dropoffCity']?.toString(),
      dropoffRegion: dropoff?['region']?.toString() ?? json['dropoffRegion']?.toString(),
      vehicleType: json['vehicleType']?.toString() ??
          shipment?['vehicleType']?.toString(),
      // Money is integer santim in the new APIs; the screens show ETB.
      estimatedPrice: (json['driverEarningSantim'] is num)
          ? (json['driverEarningSantim'] as num) / 100
          : (json['totalSantim'] is num)
              ? (json['totalSantim'] as num) / 100
              : (json['estimatedPrice'] as num?)?.toDouble() ??
                  (shipment?['estimatedPrice'] as num?)?.toDouble() ??
                  0,
      distanceKm: (json['distanceKm'] as num?)?.toDouble(),
      customerName: json['customerName']?.toString() ??
          json['customer']?['fullName']?.toString(),
      customerPhone: json['customerPhone']?.toString() ??
          json['customer']?['phone']?.toString(),
      customerPhotoUrl: json['customerPhotoUrl']?.toString() ??
          json['customer']?['photoUrl']?.toString(),
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? '') ??
          DateTime.now(),
      startedAt: DateTime.tryParse(json['startedAt']?.toString() ?? ''),
      completedAt: DateTime.tryParse(json['completedAt']?.toString() ?? ''),
      pickupPhotoUrl: json['pickupPhotoUrl']?.toString(),
      dropoffPhotoUrl: json['dropoffPhotoUrl']?.toString(),
      signatureUrl: json['signatureUrl']?.toString(),
      contractUrl: json['contractUrl']?.toString() ??
          shipment?['contractUrl']?.toString(),
      pickupConfirmedAt: DateTime.tryParse(json['pickupConfirmedAt']?.toString() ?? ''),
      deliveryConfirmedAt: DateTime.tryParse(json['deliveryConfirmedAt']?.toString() ?? ''),
      trackingPoints: points,
      customerConfirmed: json['customerConfirmed'] == true ||
          json['customerConfirmedAt'] != null,
      customerConfirmedAt: DateTime.tryParse(json['customerConfirmedAt']?.toString() ?? ''),
      scheduleType: json['scheduleType']?.toString(),
      scheduledAt: DateTime.tryParse(json['scheduledAt']?.toString() ?? ''),
      scheduledPickupAt: scheduledPickupAt,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'shipmentId': shipmentId,
    'driverId': driverId,
    // Raw design status so a cached trip re-parses to the same screen status.
    'status': designStatus.isNotEmpty ? designStatus : status,
    'awaitingPickupConfirmation': awaitingPickupConfirmation,
    'awaitingDeliveryConfirmation': awaitingDeliveryConfirmation,
    'deliveryProofAt': deliveryProofSubmitted ? DateTime.now().toIso8601String() : null,
    'pickupAddress': pickupAddress,
    'dropoffAddress': dropoffAddress,
    'pickupLat': pickupLat,
    'pickupLng': pickupLng,
    'dropoffLat': dropoffLat,
    'dropoffLng': dropoffLng,
    'cargoDescription': cargoDescription,
    'cargoType': cargoType,
    'weightKg': weightKg,
    'cargoPhotos': cargoPhotos,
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
    'vehicleType': vehicleType,
    'estimatedPrice': estimatedPrice,
    'distanceKm': distanceKm,
    'customerName': customerName,
    'customerPhone': customerPhone,
    'customerPhotoUrl': customerPhotoUrl,
    'createdAt': createdAt.toIso8601String(),
    'startedAt': startedAt?.toIso8601String(),
    'completedAt': completedAt?.toIso8601String(),
    'pickupPhotoUrl': pickupPhotoUrl,
    'dropoffPhotoUrl': dropoffPhotoUrl,
    'signatureUrl': signatureUrl,
    'contractUrl': contractUrl,
    'pickupConfirmedAt': pickupConfirmedAt?.toIso8601String(),
    'deliveryConfirmedAt': deliveryConfirmedAt?.toIso8601String(),
    'trackingPoints': trackingPoints,
    'customerConfirmed': customerConfirmed,
    'customerConfirmedAt': customerConfirmedAt?.toIso8601String(),
    'scheduleType': scheduleType,
    'scheduledAt': scheduledAt?.toIso8601String(),
    'scheduledPickupAt': scheduledPickupAt?.toIso8601String(),
  };

  // Convenience status helpers

  bool get isPending => status == 'pending';
  bool get isScheduled => status == 'scheduled';
  bool get isAccepted => status == 'accepted';
  bool get isArrivedAtPickup => status == 'arrived_at_pickup';
  bool get isInTransit => status == 'in_transit' || status == 'cargo_picked';
  bool get isArrivedAtDropoff => status == 'arrived_at_dropoff';
  bool get isDelivered => status == 'delivered';
  bool get isCompleted => status == 'completed' || status == 'delivered';
  bool get isCancelled => status == 'cancelled' || status == 'failed';
  bool get isActive => !isCompleted && !isCancelled;

  /// Trip statuses that are still running. A dispute is always timely here
  /// regardless of age, because the server returns a `null` window start while
  /// the trip has not reached a terminal state.
  static const Set<String> inProgressTripStatuses = {
    'scheduled',
    'assigned',
    'driver_arriving',
    'arrived_at_pickup',
    'cargo_picked',
    'in_transit',
    'arrived_at_dropoff',
  };

  /// Must match `DISPUTE_WINDOW_DAYS` in the backend trip service.
  static const Duration disputeWindow = Duration(days: 2);

  /// Whether this trip can back a dispute submission.
  ///
  /// Mirrors `Shipment.isDisputable` in the customer app so both platforms
  /// offer the same set of disputable trips.
  ///
  /// The dispute endpoint is keyed on the trip, so this reads [status] directly.
  /// The backend is the control point and still answers 410/409 for anything
  /// that slips through, so this only decides whether to *offer* the action — it
  /// never has to be more accurate than that. Where the answer is genuinely
  /// unknowable it returns true and defers to the server rather than hiding a
  /// dispute the server would still accept.
  bool get isDisputable {
    final trip = status.trim().toLowerCase();
    if (trip.isEmpty) return true;
    if (inProgressTripStatuses.contains(trip)) return true;

    // Terminal trip. The server anchors the window on
    // `deliveryConfirmedAt ?? completedAt ?? updatedAt`; deliveryConfirmedAt is
    // the only one of those this payload can carry. Without it there is no
    // evidence the window closed, so defer instead of hiding the action.
    final confirmed = deliveryConfirmedAt;
    if (confirmed == null) return true;

    return DateTime.now().isBefore(confirmed.add(disputeWindow));
  }

  String get statusLabel {
    switch (status) {
      case 'scheduled':
        return 'Scheduled';
      case 'assigned':
        return 'Assigned';
      case 'driver_arriving':
        return 'On the Way to Pickup';
      case 'arrived_at_pickup':
        return 'Arrived at Pickup';
      case 'cargo_picked':
        return awaitingPickupConfirmation ? 'Waiting for Pickup Confirmation' : 'Cargo Picked';
      case 'in_transit':
        return 'In Transit';
      case 'arrived_at_dropoff':
        return 'Arrived at Dropoff';
      case 'delivered':
        return 'Delivered';
      case 'completed':
        return 'Completed';
      case 'cancelled':
        return 'Cancelled';
      case 'failed':
        return 'Failed';
      default:
        return status;
    }
  }
}

/// Response from the trips listing endpoint.
class TripListResponse {
  final List<Trip> trips;
  final int total;
  final int page;
  final int limit;
  final bool hasMore;

  const TripListResponse({
    required this.trips,
    required this.total,
    required this.page,
    required this.limit,
    required this.hasMore,
  });

  /// Accepts the new envelope (`data: [...]`, `meta {page, limit, total}`) and
  /// the old one (`data: { trips: [...], total, page, limit, hasMore }`).
  factory TripListResponse.fromJson(Map<String, dynamic> json) {
    final rawData = json['data'];
    final meta = json['meta'] is Map
        ? Map<String, dynamic>.from(json['meta'] as Map)
        : null;
    final Map<String, dynamic> data = rawData is Map
        ? Map<String, dynamic>.from(rawData)
        : <String, dynamic>{
            'trips': rawData is List ? rawData : const <dynamic>[],
            if (meta != null) ...meta,
          };
    final items = (data['trips'] as List<dynamic>? ?? data['items'] as List<dynamic>? ?? const [])
        .whereType<Map>()
        .map((e) => Trip.fromJson(Map<String, dynamic>.from(e)))
        .toList();
    if (meta != null && !data.containsKey('hasMore')) {
      final page = (meta['page'] as num?)?.toInt() ?? 1;
      final limit = (meta['limit'] as num?)?.toInt() ?? 20;
      final total = (meta['total'] as num?)?.toInt() ?? items.length;
      data['hasMore'] = page * limit < total;
    }

    return TripListResponse(
      trips: items,
      total: (data['total'] as num?)?.toInt() ?? items.length,
      page: (data['page'] as num?)?.toInt() ?? 1,
      limit: (data['limit'] as num?)?.toInt() ?? 20,
      hasMore: data['hasMore'] == true,
    );
  }
}
