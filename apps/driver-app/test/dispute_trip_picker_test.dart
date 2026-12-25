import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_driver/features/disputes/providers/dispute_provider.dart';
import 'package:mobile_driver/features/home/models/trip.dart';

/// Builds a trip with only the fields the dispute-eligibility logic reads.
Trip buildTrip({
  required String id,
  required String status,
  required DateTime createdAt,
  DateTime? deliveryConfirmedAt,
  double estimatedPrice = 1000,
}) {
  return Trip(
    id: id,
    shipmentId: 'shipment-$id',
    driverId: 'driver-1',
    status: status,
    pickupAddress: 'Pickup St',
    dropoffAddress: 'Dropoff St',
    pickupLat: 9.0,
    pickupLng: 38.0,
    dropoffLat: 9.1,
    dropoffLng: 38.1,
    estimatedPrice: estimatedPrice,
    createdAt: createdAt,
    deliveryConfirmedAt: deliveryConfirmedAt,
  );
}

void main() {
  final now = DateTime.now();

  group('Trip.isDisputable — in-progress trips', () {
    test('every in-progress status is always disputable regardless of age', () {
      // The server resolves a null window start while a trip has not reached a
      // terminal state, so age must not disqualify these.
      for (final status in Trip.inProgressTripStatuses) {
        final ancient = buildTrip(
          id: status,
          status: status,
          createdAt: now.subtract(const Duration(days: 30)),
          deliveryConfirmedAt: now.subtract(const Duration(days: 30)),
        );

        expect(
          ancient.isDisputable,
          isTrue,
          reason: '$status must stay disputable while running',
        );
      }
    });

    test('an in-progress trip with no confirmation is disputable', () {
      final trip = buildTrip(
        id: 'a',
        status: 'in_transit',
        createdAt: now.subtract(const Duration(days: 5)),
      );

      expect(trip.isDisputable, isTrue);
    });
  });

  group('Trip.isDisputable — terminal trips inside the window', () {
    test('delivered just now is disputable', () {
      final trip = buildTrip(
        id: 'a',
        status: 'delivered',
        createdAt: now.subtract(const Duration(hours: 2)),
        deliveryConfirmedAt: now.subtract(const Duration(hours: 2)),
      );

      expect(trip.isDisputable, isTrue);
    });

    test('delivered just inside two days is disputable', () {
      final trip = buildTrip(
        id: 'a',
        status: 'delivered',
        createdAt: now.subtract(const Duration(days: 2)),
        deliveryConfirmedAt: now.subtract(const Duration(hours: 47)),
      );

      expect(trip.isDisputable, isTrue);
    });

    test('cancelled inside the window is still disputable', () {
      final trip = buildTrip(
        id: 'a',
        status: 'cancelled',
        createdAt: now.subtract(const Duration(hours: 5)),
        deliveryConfirmedAt: now.subtract(const Duration(hours: 5)),
      );

      expect(trip.isDisputable, isTrue);
    });
  });

  group('Trip.isDisputable — terminal trips outside the window', () {
    test('delivered more than two days ago is not disputable', () {
      final trip = buildTrip(
        id: 'a',
        status: 'delivered',
        createdAt: now.subtract(const Duration(days: 3)),
        deliveryConfirmedAt: now.subtract(const Duration(days: 3)),
      );

      expect(trip.isDisputable, isFalse);
    });

    test('exactly at the window boundary has closed', () {
      // Two days plus a margin so the assertion is not racing the clock.
      final trip = buildTrip(
        id: 'a',
        status: 'delivered',
        createdAt: now,
        deliveryConfirmedAt: now.subtract(const Duration(days: 2, seconds: 5)),
      );

      expect(trip.isDisputable, isFalse);
    });
  });

  group('Trip.isDisputable — defers to the server when unprovable', () {
    test('a terminal trip with no confirmation timestamp is offered', () {
      // The server anchors on `deliveryConfirmedAt ?? completedAt ?? updatedAt`.
      // This payload cannot prove any of those closed, so the action must stay
      // visible and let the server decide.
      final trip = buildTrip(
        id: 'a',
        status: 'delivered',
        createdAt: now.subtract(const Duration(days: 30)),
      );

      expect(trip.isDisputable, isTrue);
    });

    test('a blank status is offered rather than silently hidden', () {
      final trip = buildTrip(
        id: 'a',
        status: '   ',
        createdAt: now.subtract(const Duration(days: 30)),
        deliveryConfirmedAt: now.subtract(const Duration(days: 30)),
      );

      expect(trip.isDisputable, isTrue);
    });

    test('status matching is case and whitespace insensitive', () {
      final trip = buildTrip(
        id: 'a',
        status: '  IN_TRANSIT  ',
        createdAt: now.subtract(const Duration(days: 30)),
        deliveryConfirmedAt: now.subtract(const Duration(days: 30)),
      );

      expect(trip.isDisputable, isTrue);
    });
  });

  group('Trip.disputeWindow', () {
    test('matches DISPUTE_WINDOW_DAYS in the backend trip service', () {
      expect(Trip.disputeWindow, const Duration(days: 2));
    });

    test('in-progress set matches the backend in-progress statuses', () {
      expect(Trip.inProgressTripStatuses, {
        'scheduled',
        'assigned',
        'driver_arriving',
        'arrived_at_pickup',
        'cargo_picked',
        'in_transit',
        'arrived_at_dropoff',
      });
    });
  });

  group('mergeDisputableTrips', () {
    test('includes an active trip that history cannot return', () {
      // This is the regression the picker exists for: `/trips/my` history only
      // returns delivered/cancelled, so the trip a driver just finished is
      // reachable solely through the active list.
      final active = buildTrip(
        id: 'active-1',
        status: 'in_transit',
        createdAt: now,
      );

      final merged = mergeDisputableTrips(
        activeTrips: [active],
        historyTrips: const [],
      );

      expect(merged.map((t) => t.id), ['active-1']);
    });

    test('drops a history trip whose window has closed', () {
      final stale = buildTrip(
        id: 'stale-1',
        status: 'delivered',
        createdAt: now.subtract(const Duration(days: 10)),
        deliveryConfirmedAt: now.subtract(const Duration(days: 10)),
      );

      final merged = mergeDisputableTrips(
        activeTrips: const [],
        historyTrips: [stale],
      );

      expect(merged, isEmpty);
    });

    test('keeps a history trip still inside the window', () {
      final recent = buildTrip(
        id: 'recent-1',
        status: 'delivered',
        createdAt: now.subtract(const Duration(hours: 3)),
        deliveryConfirmedAt: now.subtract(const Duration(hours: 3)),
      );

      final merged = mergeDisputableTrips(
        activeTrips: const [],
        historyTrips: [recent],
      );

      expect(merged.map((t) => t.id), ['recent-1']);
    });

    test('does not duplicate a trip present in both sources', () {
      final trip = buildTrip(
        id: 'shared-1',
        status: 'delivered',
        createdAt: now,
        deliveryConfirmedAt: now,
      );

      final merged = mergeDisputableTrips(
        activeTrips: [trip],
        historyTrips: [trip],
      );

      expect(merged, hasLength(1));
    });

    test('orders newest first so the likely intended trip is at the top', () {
      final older = buildTrip(
        id: 'older',
        status: 'delivered',
        createdAt: now.subtract(const Duration(days: 1)),
        deliveryConfirmedAt: now.subtract(const Duration(days: 1)),
      );
      final newer = buildTrip(
        id: 'newer',
        status: 'delivered',
        createdAt: now,
        deliveryConfirmedAt: now,
      );

      final merged = mergeDisputableTrips(
        activeTrips: const [],
        historyTrips: [older, newer],
      );

      expect(merged.map((t) => t.id), ['newer', 'older']);
    });

    test('returns an empty list when neither source has anything eligible', () {
      final merged = mergeDisputableTrips(
        activeTrips: const [],
        historyTrips: const [],
      );

      expect(merged, isEmpty);
    });
  });
}
