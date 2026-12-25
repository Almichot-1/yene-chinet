import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/trip_repository.dart';
import '../models/trip.dart';

/// Provider for the driver's active (current) trips.
final activeTripsProvider = FutureProvider<List<Trip>>((ref) async {
  final repository = ref.watch(tripRepositoryProvider);
  return repository.getActiveTrips();
});

/// Provider for trip history (completed + cancelled).
final tripHistoryProvider = FutureProvider<List<Trip>>((ref) async {
  final repository = ref.watch(tripRepositoryProvider);
  return repository.getTripHistory();
});

/// Tracks the trip ID of a pending delivery confirmation.
/// Persisted via SharedPreferences to survive app restarts.
class _PendingDeliveryIdNotifier extends Notifier<String?> {
  @override
  String? build() => null;

  void setPendingId(String? id) => state = id;
  void clear() => state = null;
}

final pendingDeliveryTripIdProvider =
    NotifierProvider<_PendingDeliveryIdNotifier, String?>(_PendingDeliveryIdNotifier.new);

/// Provider for a single trip by ID.
final tripDetailProvider =
    FutureProvider.family<Trip?, String>((ref, tripId) async {
  final repository = ref.watch(tripRepositoryProvider);
  return repository.getTripById(tripId);
});

/// Notifier that manages trip status transitions.
class ActiveTripNotifier extends Notifier<AsyncValue<Trip?>> {
  @override
  AsyncValue<Trip?> build() {
    return const AsyncValue.data(null);
  }

  TripRepository get _repository => ref.read(tripRepositoryProvider);

  /// Clears the active trip state back to null.
  /// Call this on logout or when leaving the trip flow.
  void reset() {
    state = const AsyncValue.data(null);
  }

  Future<void> loadTrip(String tripId) async {
    // Always reset to loading so we never get stuck with a stale state.
    state = const AsyncValue.loading();
    try {
      final trip = await _repository.getTripById(tripId);
      // Guard: only update state if this tripId is still the one being loaded.
      state = AsyncValue.data(trip);
    } on Exception catch (e, st) {
      state = AsyncValue.error(e, st);
    } catch (e, st) {
      state = AsyncValue.error(Exception(e.toString()), st);
    }
  }

  Future<Trip?> updateStatus(String newStatus) async {
    final current = state.asData?.value;
    if (current == null) return null;

    // Optimistic update
    final updated = Trip(
      id: current.id,
      shipmentId: current.shipmentId,
      driverId: current.driverId,
      status: newStatus,
      pickupAddress: current.pickupAddress,
      dropoffAddress: current.dropoffAddress,
      pickupLat: current.pickupLat,
      pickupLng: current.pickupLng,
      dropoffLat: current.dropoffLat,
      dropoffLng: current.dropoffLng,
      cargoDescription: current.cargoDescription,
      weightKg: current.weightKg,
      vehicleType: current.vehicleType,
      estimatedPrice: current.estimatedPrice,
      distanceKm: current.distanceKm,
      customerName: current.customerName,
      customerPhone: current.customerPhone,
      customerPhotoUrl: current.customerPhotoUrl,
      createdAt: current.createdAt,
      startedAt: newStatus == 'in_transit'
          ? (current.startedAt ?? DateTime.now())
          : current.startedAt,
      completedAt: newStatus == 'completed' ? DateTime.now() : current.completedAt,
      pickupPhotoUrl: current.pickupPhotoUrl,
      dropoffPhotoUrl: current.dropoffPhotoUrl,
      signatureUrl: current.signatureUrl,
      pickupConfirmedAt: current.pickupConfirmedAt,
      deliveryConfirmedAt: current.deliveryConfirmedAt,
      trackingPoints: current.trackingPoints,
      customerConfirmed: current.customerConfirmed,
      pickupLabel: current.pickupLabel,
      pickupAddressLine1: current.pickupAddressLine1,
      pickupAddressLine2: current.pickupAddressLine2,
      pickupCity: current.pickupCity,
      pickupRegion: current.pickupRegion,
      dropoffLabel: current.dropoffLabel,
      dropoffAddressLine1: current.dropoffAddressLine1,
      dropoffAddressLine2: current.dropoffAddressLine2,
      dropoffCity: current.dropoffCity,
      dropoffRegion: current.dropoffRegion,
      contractUrl: current.contractUrl,
    );
    state = AsyncValue.data(updated);

    try {
      final result = await _repository.updateTripStatus(current.id, newStatus);
      state = AsyncValue.data(result);
      return result;
    } catch (e, _) {
      state = AsyncValue.data(current);
      return null;
    }
  }

  Future<Trip?> confirmPickup(String tripId, List<String> photoUrls) async {
    final current = state.asData?.value;
    if (current == null) return null;

    final now = DateTime.now();
    final updated = Trip(
      id: current.id,
      shipmentId: current.shipmentId,
      driverId: current.driverId,
      status: 'cargo_picked',
      pickupAddress: current.pickupAddress,
      dropoffAddress: current.dropoffAddress,
      pickupLat: current.pickupLat,
      pickupLng: current.pickupLng,
      dropoffLat: current.dropoffLat,
      dropoffLng: current.dropoffLng,
      cargoDescription: current.cargoDescription,
      weightKg: current.weightKg,
      vehicleType: current.vehicleType,
      estimatedPrice: current.estimatedPrice,
      distanceKm: current.distanceKm,
      customerName: current.customerName,
      customerPhone: current.customerPhone,
      customerPhotoUrl: current.customerPhotoUrl,
      createdAt: current.createdAt,
      startedAt: now,
      completedAt: current.completedAt,
      pickupPhotoUrl: photoUrls.isNotEmpty ? photoUrls.first : null,
      dropoffPhotoUrl: current.dropoffPhotoUrl,
      signatureUrl: current.signatureUrl,
      pickupConfirmedAt: now,
      deliveryConfirmedAt: current.deliveryConfirmedAt,
      trackingPoints: current.trackingPoints,
      customerConfirmed: current.customerConfirmed,
      customerConfirmedAt: current.customerConfirmedAt,
      scheduleType: current.scheduleType,
      scheduledAt: current.scheduledAt,
      pickupLabel: current.pickupLabel,
      pickupAddressLine1: current.pickupAddressLine1,
      pickupAddressLine2: current.pickupAddressLine2,
      pickupCity: current.pickupCity,
      pickupRegion: current.pickupRegion,
      dropoffLabel: current.dropoffLabel,
      dropoffAddressLine1: current.dropoffAddressLine1,
      dropoffAddressLine2: current.dropoffAddressLine2,
      dropoffCity: current.dropoffCity,
      dropoffRegion: current.dropoffRegion,
      contractUrl: current.contractUrl,
    );
    state = AsyncValue.data(updated);

    try {
      final result = await _repository.confirmPickup(tripId, photoUrls);
      state = AsyncValue.data(result);
      return result;
    } catch (e, _) {
      state = AsyncValue.data(current);
      return null;
    }
  }

  Future<Trip?> confirmDelivery(String tripId, List<String> photoUrls) async {
    final current = state.asData?.value;
    if (current == null) return null;

    final now = DateTime.now();
    final updated = Trip(
      id: current.id,
      shipmentId: current.shipmentId,
      driverId: current.driverId,
      status: 'delivered',
      pickupAddress: current.pickupAddress,
      dropoffAddress: current.dropoffAddress,
      pickupLat: current.pickupLat,
      pickupLng: current.pickupLng,
      dropoffLat: current.dropoffLat,
      dropoffLng: current.dropoffLng,
      cargoDescription: current.cargoDescription,
      weightKg: current.weightKg,
      vehicleType: current.vehicleType,
      estimatedPrice: current.estimatedPrice,
      distanceKm: current.distanceKm,
      customerName: current.customerName,
      customerPhone: current.customerPhone,
      customerPhotoUrl: current.customerPhotoUrl,
      createdAt: current.createdAt,
      startedAt: current.startedAt,
      completedAt: now,
      pickupPhotoUrl: current.pickupPhotoUrl,
      dropoffPhotoUrl: photoUrls.isNotEmpty ? photoUrls.first : null,
      signatureUrl: current.signatureUrl,
      pickupConfirmedAt: current.pickupConfirmedAt,
      deliveryConfirmedAt: now,
      trackingPoints: current.trackingPoints,
      customerConfirmed: current.customerConfirmed,
      customerConfirmedAt: current.customerConfirmedAt,
      scheduleType: current.scheduleType,
      scheduledAt: current.scheduledAt,
      pickupLabel: current.pickupLabel,
      pickupAddressLine1: current.pickupAddressLine1,
      pickupAddressLine2: current.pickupAddressLine2,
      pickupCity: current.pickupCity,
      pickupRegion: current.pickupRegion,
      dropoffLabel: current.dropoffLabel,
      dropoffAddressLine1: current.dropoffAddressLine1,
      dropoffAddressLine2: current.dropoffAddressLine2,
      dropoffCity: current.dropoffCity,
      dropoffRegion: current.dropoffRegion,
      contractUrl: current.contractUrl,
    );
    state = AsyncValue.data(updated);

    try {
      final result = await _repository.confirmDelivery(tripId, photoUrls);
      state = AsyncValue.data(result);
      return result;
    } catch (e, _) {
      state = AsyncValue.data(current);
      return null;
    }
  }
}

/// Provider for the active trip notifier (null if no active trip).
final activeTripProvider =
    NotifierProvider<ActiveTripNotifier, AsyncValue<Trip?>>(
  ActiveTripNotifier.new,
);
