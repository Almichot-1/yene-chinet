import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/job_repository.dart';
import '../data/trip_repository.dart';
import '../models/shipment_offer.dart';
import '../models/trip.dart';

/// Provider that fetches available (pending) job offers.
final availableJobsProvider = FutureProvider<List<ShipmentOffer>>((ref) async {
  final repository = ref.watch(jobRepositoryProvider);
  return repository.getAvailableOffers();
});

/// Provider that fetches the driver's scheduled (upcoming) trips.
final scheduledJobsProvider = FutureProvider<List<Trip>>((ref) async {
  final repository = ref.watch(tripRepositoryProvider);
  return repository.getScheduledTrips();
});

/// Provider that fetches jobs filtered by status.
final jobsByStatusProvider =
    FutureProvider.family<List<ShipmentOffer>, String>((ref, status) async {
  final repository = ref.watch(jobRepositoryProvider);
  return repository.getOffersByStatus(status);
});

/// Notifier that manages the full job offer lifecycle for the current screen.
///
/// Holds the list of offers, loading/error state, and supports
/// accept/reject actions that optimistically update the UI.
class JobOfferListNotifier extends Notifier<AsyncValue<List<ShipmentOffer>>> {
  @override
  AsyncValue<List<ShipmentOffer>> build() {
    _load();
    return const AsyncValue.loading();
  }

  JobRepository get _repository => ref.read(jobRepositoryProvider);

  Future<void> _load() async {
    state = const AsyncValue.loading();
    try {
      final offers = await _repository.getAvailableOffers();
      state = AsyncValue.data(offers);
    } catch (e, st) {
      state = AsyncValue.error(e, st);
    }
  }

  Future<void> refresh() => _load();

  /// Accept an offer. Optimistically removes it from the list.
  /// Returns the tripId on success.
  Future<String> acceptOffer(String offerId) async {
    state.whenData((offers) {
      state = AsyncValue.data(
        offers.where((o) => o.id != offerId).toList(),
      );
    });

    try {
      final tripId = await _repository.acceptOffer(offerId);
      return tripId;
    } catch (e, st) {
      try {
        await _load();
      } catch (_) {
        // _load failed too — preserve original error
      }
      throw Error.throwWithStackTrace(e, st);
    }
  }

  /// Reject an offer. Optimistically removes it from the list.
  Future<void> rejectOffer(String offerId) async {
    state.whenData((offers) {
      state = AsyncValue.data(
        offers.where((o) => o.id != offerId).toList(),
      );
    });

    try {
      await _repository.rejectOffer(offerId);
    } catch (e, st) {
      try {
        await _load();
      } catch (_) {
        // _load failed too — preserve original error
      }
      throw Error.throwWithStackTrace(e, st);
    }
  }

}

/// Provider that creates a [JobOfferListNotifier].
final jobOfferListProvider =
    NotifierProvider<JobOfferListNotifier, AsyncValue<List<ShipmentOffer>>>(
  JobOfferListNotifier.new,
);

/// Provider for a single offer detail.
final offerDetailProvider =
    FutureProvider.family.autoDispose<ShipmentOffer?, String>((ref, offerId) async {
  final repository = ref.watch(jobRepositoryProvider);
  return repository.getOfferById(offerId);
});
