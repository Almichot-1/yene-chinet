import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/utils.dart';
import 'booking.dart';

class Shipment {
  final String id;
  final String origin;
  final String destination;
  final String status;
  final DateTime date;
  final String driverName;
  final String truckType;
  final String amount;
  final String? cargoType;
  final String? weight;
  final String? loadDescription;
  final String? driverPhone;
  final double driverRating;
  final String? vehiclePlateNumber;
  final String? vehicleType;
  final String? vehicleBrand;
  final String? vehicleModel;
  final List<String> pickupPhotoUrls;
  final String? pickupDocumentUrl;
  final DateTime? pickupConfirmedAt;
  final List<String> deliveryPhotoUrls;
  final String? deliveryDocumentUrl;
  final DateTime? deliveryConfirmedAt;
  final DateTime? customerConfirmedAt;
  final double? pickupLat;
  final double? pickupLng;
  final double? destinationLat;
  final double? destinationLng;
  final String? tripId;

  /// Raw `Trip.status` (snake_case) from the nested trip object.
  ///
  /// [status] is the *FreightRequest* status and is display-formatted, so it
  /// cannot be used for trip-scoped rules. The two diverge in practice: a
  /// delivered trip routinely still reports a FreightRequest status of
  /// `in_transit`. Dispute rules key off the trip, so the raw trip status is
  /// carried separately.
  final String? tripStatus;
  final String? scheduleType;
  final DateTime? pickupSchedule;
  final DateTime? scheduledAt;
  final DateTime? pickupWindowEnd;
  final String? contractPdfUrl;

  Shipment({
    required this.id,
    required this.origin,
    required this.destination,
    required this.status,
    required this.date,
    required this.driverName,
    required this.truckType,
    required this.amount,
    this.cargoType,
    this.weight,
    this.loadDescription,
    this.driverPhone,
    this.driverRating = 0.0,
    this.vehiclePlateNumber,
    this.vehicleType,
    this.vehicleBrand,
    this.vehicleModel,
    this.pickupPhotoUrls = const [],
    this.pickupDocumentUrl,
    this.pickupConfirmedAt,
    this.deliveryPhotoUrls = const [],
    this.deliveryDocumentUrl,
    this.deliveryConfirmedAt,
    this.customerConfirmedAt,
    this.pickupLat,
    this.pickupLng,
    this.destinationLat,
    this.destinationLng,
    this.tripId,
    this.tripStatus,
    this.scheduleType,
    this.pickupSchedule,
    this.scheduledAt,
    this.pickupWindowEnd,
    this.contractPdfUrl,
  });

  /// Maps an order-service status (design 7.2, UPPER_CASE) to the display
  /// label the screens were built around. Old snake_case values still map.
  ///
  /// DRAFT / QUOTED / AWAITING_PAYMENT -> "Pending" (not paid yet)
  /// SEARCHING -> "Matching" ("Scheduled" for scheduled orders)
  /// NO_DRIVER -> "No Driver Found"
  /// ASSIGNED -> "Driver Assigned" ("Driver Reserved" for scheduled orders)
  /// PICKED_UP / IN_TRANSIT -> "In Transit"
  /// DELIVERED -> "Delivered", COMPLETED -> "Completed"
  /// DISPUTED -> "Disputed", REFUND_PENDING / REFUNDED -> "Refunded" or
  /// "Refund Pending" (treated as closed), CANCELLED -> "Cancelled"
  static String displayStatus(String raw, [String? scheduleType]) {
    final scheduled = scheduleType == 'scheduled';
    switch (raw.trim().toUpperCase()) {
      case 'DRAFT':
      case 'QUOTED':
      case 'AWAITING_PAYMENT':
      case 'PENDING':
        return 'Pending';
      case 'SEARCHING':
      case 'MATCHING':
        return scheduled ? 'Scheduled' : 'Matching';
      case 'SCHEDULED':
        return 'Scheduled';
      case 'NO_DRIVER':
      case 'MATCHING_FAILED':
        return 'No Driver Found';
      case 'ASSIGNED':
      case 'DRIVER_ASSIGNED':
        return scheduled ? 'Driver Reserved' : 'Driver Assigned';
      case 'PICKED_UP':
      case 'IN_TRANSIT':
        return 'In Transit';
      case 'DELIVERED':
        return 'Delivered';
      case 'COMPLETED':
        return 'Completed';
      case 'DISPUTED':
        return 'Disputed';
      case 'REFUND_PENDING':
        return 'Refund Pending';
      case 'REFUNDED':
        return 'Refunded';
      case 'CANCELLED':
        return 'Cancelled';
      case 'ACTIVE':
        return 'Active';
      default:
        final s = raw.trim();
        return s.isEmpty ? 'Pending' : s[0].toUpperCase() + s.substring(1).toLowerCase();
    }
  }

  /// Canonical lower-case display status used by the screens' comparisons.
  /// Accepts display labels, old snake_case values and design UPPER_CASE values.
  static String normalizeStatus(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isNotEmpty && trimmed == trimmed.toUpperCase() && trimmed.contains(RegExp(r'[A-Z]'))) {
      final label = displayStatus(trimmed).toLowerCase();
      // Refunds close the order from the customer's point of view.
      if (label == 'refunded' || label == 'refund pending') return 'cancelled';
      return label;
    }
    final s = trimmed.toLowerCase();
    switch (s) {
      case 'driver_assigned':
        return 'driver assigned';
      case 'in_transit':
        return 'in transit';
      case 'matching_failed':
        return 'no driver found';
      case 'refunded':
      case 'refund pending':
        return 'cancelled';
      default:
        return s;
    }
  }

  bool get isCompleted =>
      normalizeStatus(status) == 'completed' || customerConfirmedAt != null;
  bool get isDelivered => normalizeStatus(status) == 'delivered';
  bool get isCancelled => normalizeStatus(status) == 'cancelled';
  bool get isInTransit => normalizeStatus(status) == 'in transit';
  bool get isScheduled => scheduleType == 'scheduled';
  bool get isPendingScheduled =>
      isScheduled && normalizeStatus(status) == 'scheduled';
  bool get isDriverAssigned => normalizeStatus(status) == 'driver assigned';

  /// Trip statuses that are still running. A dispute is always timely here,
  /// regardless of age, so the two-day window does not apply.
  static const Set<String> inProgressTripStatuses = {
    // trip-service lifecycle (design 5.9), compared lower-cased
    'assigned',
    'driver_en_route',
    'arrived_pickup',
    'picked_up',
    'in_transit',
    'arrived_dropoff',
    // old values, kept for cached payloads
    'scheduled',
    'driver_arriving',
    'cargo_picked',
    'arrived_at_dropoff',
  };

  /// Must match `DISPUTE_WINDOW_HOURS` (48 h) in admin-service.
  static const Duration disputeWindow = Duration(days: 2);

  /// Whether this shipment can back a dispute submission.
  ///
  /// The dispute endpoint is keyed on the **trip**, so this deliberately uses
  /// [tripStatus] rather than the display-formatted FreightRequest [status].
  /// The backend is the control point and still returns 410/409 for anything
  /// that slips through, so this only decides whether to *offer* the action —
  /// it never has to be more accurate than that. Where the answer is genuinely
  /// unknowable it returns true and defers to the server rather than hiding a
  /// dispute the server would still accept.
  bool get isDisputable {
    if ((tripId ?? '').isEmpty) return false;

    final trip = tripStatus?.trim().toLowerCase();
    if (trip == null || trip.isEmpty) return true;
    if (inProgressTripStatuses.contains(trip)) return true;

    // Terminal trip. The server anchors the window on
    // `deliveryConfirmedAt ?? completedAt ?? updatedAt`; deliveryConfirmedAt is
    // the only one of those this payload can carry. Without it there is no
    // evidence the window closed, so defer instead of hiding the action.
    final confirmed = deliveryConfirmedAt;
    if (confirmed == null) return true;

    return DateTime.now().isBefore(confirmed.add(disputeWindow));
  }

  Color statusColor(AppSemanticColors colors) {
    final s = normalizeStatus(status);
    if (s == 'cancelled' || s == 'no driver found') return colors.danger;
    if (s == 'pending' || s == 'scheduled' || s == 'matching') {
      return colors.accent;
    }
    if (s == 'driver assigned' || s == 'in transit') {
      return colors.primaryAction;
    }
    if (s == 'delivered') return colors.success;
    if (s == 'completed') return colors.success;
    return colors.primaryAction;
  }

  String statusLabel(BuildContext context) {
    final s = normalizeStatus(status);
    switch (s) {
      case 'pending':
        return context.tr('shipments.status.pending');
      case 'scheduled':
        return context.tr('shipments.status.scheduled');
      case 'matching':
        return context.tr('shipments.status.matching');
      case 'driver assigned':
        return context.tr('shipments.status.driverAssigned');
      case 'in transit':
        return context.tr('shipments.status.inTransit');
      case 'delivered':
        return context.tr('shipments.status.delivered');
      case 'completed':
        return context.tr('shipments.status.completed');
      case 'cancelled':
        return context.tr('shipments.status.cancelled');
      case 'no driver found':
        return context.tr('shipments.status.noDriverFound');
      default:
        // Capitalize the first letter if no translation matches
        if (s.isEmpty) return s;
        return s[0].toUpperCase() + s.substring(1);
    }
  }

  String get dateLabel => formatDateLabel(date);

  Booking toBooking() {
    return Booking(
      id: id,
      shipmentId: id,
      pickup: origin,
      dropoff: destination,
      distance: '',
      estimatedTime: '',
      cargoType: cargoType ?? '',
      weight: weight ?? '',
      loadDescription: loadDescription ?? '',
      subtotal: amount,
      serviceFee: '0',
      taxes: '0',
      total: amount,
      scheduleType: scheduleType,
      pickupScheduleIso: pickupSchedule?.toIso8601String(),
    );
  }
}

/// Friendly, localized unit for a raw backend truck-type code.
String localizedTruckTypeLabel(BuildContext context, String truckType) {
  switch (truckType) {
    case 'PICKUP':
    case 'pickup':
    case 'Pickup':
      return context.tr('truck.type.pickup');
    case 'MINI_TRUCK':
    case 'Mini Truck':
    case 'mini truck':
    case 'mini_truck':
      return context.tr('truck.type.mini');
    case 'MEDIUM_TRUCK':
    case 'Medium Truck':
    case 'medium truck':
    case 'medium_truck':
      return context.tr('truck.type.medium');
    case 'HEAVY_TRUCK':
    case 'Heavy Truck':
    case 'heavy truck':
    case 'heavy_truck':
      return context.tr('truck.type.heavy');
    default:
      return truckType;
  }
}

/// Friendly, localized label for a [Shipment]'s truck type.
extension ShipmentTruckType on Shipment {
  String localizedTruckType(BuildContext context) =>
      localizedTruckTypeLabel(context, truckType);
}
