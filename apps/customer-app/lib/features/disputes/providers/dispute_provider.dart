import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/api_exceptions.dart';
import '../../home/models/shipment.dart';
import '../../home/providers/shipment_provider.dart';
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
    String? orderId,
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
            orderId: orderId,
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

/// Shipments the customer can currently file a dispute against.
///
/// Built from `/shipments/my` rather than `/trips/my`, which is driver/admin
/// only. `isDisputable` intentionally defers to the server when the window
/// cannot be proven closed, so this list may occasionally include a trip the
/// backend will reject with 410 — the UI surfaces that message.
final disputableShipmentsProvider = FutureProvider.autoDispose<List<Shipment>>((
  ref,
) async {
  final shipments = await ref.watch(myShipmentsProvider.future);
  return shipments.where((s) => s.isDisputable).toList();
});
