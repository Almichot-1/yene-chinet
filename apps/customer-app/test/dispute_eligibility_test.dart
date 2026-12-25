import 'package:flutter_test/flutter_test.dart';

import 'package:mobile_customer/features/home/models/shipment.dart';

/// Pins the client-side dispute gating to the backend rule in
/// `resolveDisputeWindowStart` / `IN_PROGRESS_TRIP_STATUSES`
/// (backend/src/services/trip.service.ts).
///
/// The server is the control point; this only decides whether the action is
/// *offered*, and it must never hide a dispute the server would still accept.
Shipment build({
  String? tripId = 'trip-1',
  String? tripStatus,
  DateTime? deliveryConfirmedAt,
  String status = 'In Transit',
  DateTime? date,
}) {
  return Shipment(
    id: 'shipment-1',
    origin: 'Addis Ababa',
    destination: 'Adama',
    status: status,
    date: date ?? DateTime(2026, 10, 1),
    driverName: 'Driver',
    truckType: 'Truck',
    amount: '1000 ETB',
    tripId: tripId,
    tripStatus: tripStatus,
    deliveryConfirmedAt: deliveryConfirmedAt,
  );
}

void main() {
  group('Shipment.isDisputable', () {
    test('is false without a trip, because there is no endpoint to call', () {
      expect(build(tripId: null, tripStatus: 'in_transit').isDisputable, false);
      expect(build(tripId: '', tripStatus: 'in_transit').isDisputable, false);
    });

    test('allows every in-progress trip status regardless of age', () {
      final longAgo = DateTime.now().subtract(const Duration(days: 30));
      for (final status in Shipment.inProgressTripStatuses) {
        expect(
          build(
            // Display status deliberately looks terminal, and the anchor is far
            // outside the window. The only reason to return true is that the
            // *trip* status is still running, so this discriminates trip status
            // from display status.
            status: 'Cancelled',
            tripStatus: status,
            deliveryConfirmedAt: longAgo,
          ).isDisputable,
          isTrue,
          reason: '$status must always be disputable',
        );
      }
    });

    test('allows a terminal trip still inside the two-day window', () {
      final confirmed = DateTime.now().subtract(const Duration(hours: 30));
      expect(
        build(tripStatus: 'delivered', deliveryConfirmedAt: confirmed)
            .isDisputable,
        isTrue,
      );
    });

    test('blocks a terminal trip once the window has closed', () {
      final confirmed = DateTime.now().subtract(const Duration(days: 3));
      expect(
        build(tripStatus: 'delivered', deliveryConfirmedAt: confirmed)
            .isDisputable,
        isFalse,
      );
    });

    test('honours the exact two-day boundary', () {
      final confirmed = DateTime.now().subtract(
        const Duration(hours: 47, minutes: 59),
      );
      expect(
        build(tripStatus: 'delivered', deliveryConfirmedAt: confirmed)
            .isDisputable,
        isTrue,
      );
    });

    test('defers to the server when a terminal trip has no anchor', () {
      // deliveryConfirmedAt is null in most real rows, and the server then falls
      // back to completedAt/updatedAt, which this payload does not carry.
      // Guessing here would hide disputes the server would still accept.
      expect(
        build(tripStatus: 'delivered').isDisputable,
        isTrue,
        reason: 'no anchor means no evidence the window closed',
      );
      expect(build(tripStatus: 'cancelled').isDisputable, isTrue);
    });

    test('defers to the server when the trip status is unknown', () {
      expect(build(tripStatus: null).isDisputable, isTrue);
      expect(build(tripStatus: '').isDisputable, isTrue);
    });

    test('uses the trip status, not the FreightRequest display status', () {
      // A delivered trip routinely still reports a FreightRequest status of
      // 'In Transit'; keying off that would offer a dispute the server rejects.
      final stale = DateTime.now().subtract(const Duration(days: 9));
      final shipment = build(
        status: 'In Transit',
        tripStatus: 'delivered',
        deliveryConfirmedAt: stale,
      );
      expect(Shipment.normalizeStatus(shipment.status), 'in transit');
      expect(shipment.isDisputable, isFalse);

      // ...and the inverse: display status terminal, trip still running.
      final running = build(
        status: 'Cancelled',
        tripStatus: 'in_transit',
        deliveryConfirmedAt: stale,
      );
      expect(running.isDisputable, isTrue);
    });

    test('matches the backend dispute window length', () {
      expect(Shipment.disputeWindow, const Duration(days: 2));
    });
  });

  group('tripStatus passthrough', () {
    test('is independent of the display-formatted status', () {
      final shipment = build(status: 'Cancelled', tripStatus: 'delivered');
      expect(shipment.isCancelled, isTrue);
      expect(shipment.tripStatus, 'delivered');
    });
  });
}
