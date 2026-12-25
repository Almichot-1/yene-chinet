import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/api_exceptions.dart';
import '../../home/models/trip.dart';
import '../../home/providers/trip_provider.dart';
import '../data/dispute_repository.dart';

/// Why a submission failed, in a form the UI can localise.
///
/// Raw server strings are English-only, so the HTTP status is mapped to a
/// translation key instead of being shown verbatim.
enum DisputeFailure {
  alreadyOpen,
  windowClosed,
  notYourTrip,
  invalid,
  network,
  unknown,
}

class DisputeSubmitState {
  final bool isSubmitting;
  final DisputeFailure? failure;

  const DisputeSubmitState({this.isSubmitting = false, this.failure});

  /// Maps a thrown error onto a localisable failure. Raw server messages are
  /// English-only, so the status code — not the message — drives the UI text.
  static DisputeFailure failureFor(Object error) {
    if (error is ApiException) {
      return switch (error.statusCode) {
        409 => DisputeFailure.alreadyOpen,
        410 => DisputeFailure.windowClosed,
        403 => DisputeFailure.notYourTrip,
        422 => DisputeFailure.invalid,
        _ => DisputeFailure.unknown,
      };
    }
    return DisputeFailure.network;
  }

  DisputeSubmitState copyWith({
    bool? isSubmitting,
    DisputeFailure? failure,
    bool clearFailure = false,
  }) {
    return DisputeSubmitState(
      isSubmitting: isSubmitting ?? this.isSubmitting,
      failure: clearFailure ? null : (failure ?? this.failure),
    );
  }
}

class DisputeSubmitNotifier extends Notifier<DisputeSubmitState> {
  @override
  DisputeSubmitState build() => const DisputeSubmitState();

  /// Returns true when the dispute was created. Errors are left in [state] for
  /// the caller to render, so a failed attempt is never mistaken for success.
  Future<bool> submit({
    required String tripId,
    required DisputeReason reason,
    String? description,
  }) async {
    if (state.isSubmitting) return false;
    state = state.copyWith(isSubmitting: true, clearFailure: true);

    try {
      await ref
          .read(disputeRepositoryProvider)
          .submitDispute(
            tripId: tripId,
            reason: reason,
            description: description,
          );
      state = const DisputeSubmitState();
      return true;
    } catch (e) {
      if (kDebugMode) {
        debugPrint('DisputeSubmitNotifier.submit failed: $e');
      }
      state = DisputeSubmitState(
        isSubmitting: false,
        failure: DisputeSubmitState.failureFor(e),
      );
      return false;
    }
  }
}

final disputeSubmitProvider =
    NotifierProvider.autoDispose<DisputeSubmitNotifier, DisputeSubmitState>(
      DisputeSubmitNotifier.new,
    );

/// Merges the trips a driver can currently file a dispute against.
///
/// Two sources are needed because neither alone is sufficient:
///
/// * `activeTripsProvider` returns in-flight trips. A dispute there is always
///   timely, so they never age out.
/// * `tripHistoryProvider` requests only `delivered,cancelled`, so a driver can
///   never dispute the trip they just finished — which is precisely the case
///   this provider exists to fix.
///
/// Extracted as a pure function so the merge, dedupe and window filtering are
/// unit-testable without standing up the HTTP layer.
List<Trip> mergeDisputableTrips({
  required List<Trip> activeTrips,
  required List<Trip> historyTrips,
}) {
  final byId = <String, Trip>{};

  for (final trip in [...activeTrips, ...historyTrips]) {
    // Active trips bypass `isDisputable`'s window check, but they are already
    // in flight so there is no age to test in the first place.
    if (!trip.isDisputable) continue;
    byId[trip.id] = trip;
  }

  final merged = byId.values.toList()
    // Newest first, so the trip a driver most likely means is at the top.
    ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
  return merged;
}

/// Trips the driver can currently file a dispute against.
///
/// `isDisputable` intentionally defers to the server when the window cannot be
/// proven closed, so this list may occasionally include a trip the backend will
/// reject with 410 — the UI surfaces that message.
final disputableTripsProvider = FutureProvider.autoDispose<List<Trip>>((
  ref,
) async {
  // Both endpoints are independent, so fetch them concurrently rather than
  // letting one delay the other.
  final results = await Future.wait([
    ref.watch(activeTripsProvider.future),
    ref.watch(tripHistoryProvider.future),
  ]);

  return mergeDisputableTrips(
    activeTrips: results[0],
    historyTrips: results[1],
  );
});
