import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/providers/gps_broadcast_provider.dart';
import '../data/driver_repository.dart';

final onlineStatusProvider = NotifierProvider<OnlineStatusNotifier, bool>(
  OnlineStatusNotifier.new,
);

/// Driver presence (Supply, design 5.5): `POST /drivers/me/online {lat,lng}` and
/// `POST /drivers/me/offline`, then a heartbeat every 30 s from
/// [GpsBroadcastNotifier]. The old socket `driver:status` event is gone.
class OnlineStatusNotifier extends Notifier<bool> {
  @override
  bool build() {
    _initFromBackend();
    return false;
  }

  Future<void> _initFromBackend() async {
    try {
      final profile = await ref.read(driverRepositoryProvider).getMyDriverProfile();
      if (profile != null) {
        state = profile.onlineStatus;
      }
    } catch (_) {
      // Remain false on failure
    }
  }

  Future<void> toggle() async {
    final next = !state;
    final previous = state;
    state = next;
    try {
      await ref.read(driverRepositoryProvider).updateOnlineStatus(next);
      if (next) {
        await ref.read(gpsBroadcastProvider.notifier).startBroadcast();
        await ref.read(gpsBroadcastProvider.notifier).publishCurrentPosition();
      }
    } catch (e) {
      state = previous;
      rethrow;
    }
  }
}
