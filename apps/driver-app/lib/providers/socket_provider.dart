import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/config.dart';
import '../core/socket_events.dart';
import '../features/home/providers/earnings_provider.dart';
import '../features/home/providers/job_provider.dart';
import '../features/home/providers/notification_provider.dart';
import '../features/home/providers/trip_provider.dart';
import '../services/socket_service.dart';

final socketServiceProvider = Provider<SocketService>((ref) {
  return SocketService();
});

final socketProvider = NotifierProvider<SocketNotifier, AsyncValue<void>>(
  SocketNotifier.new,
);

class SocketNotifier extends Notifier<AsyncValue<void>> {
  SocketService get _service => ref.read(socketServiceProvider);
  // ignore: unused_field
  String? _userId;

  @override
  AsyncValue<void> build() {
    ref.onDispose(() => _service.disconnect());
    return const AsyncValue.data(null);
  }

  Future<void> connect({
    required String userId,
    required String token,
    SocketTokenProvider? tokenProvider,
  }) async {
    _userId = userId;
    state = const AsyncValue.loading();
    try {
      _service.disconnect();
      _service.onConnected = _onReconnected;
      _service.onConnectError = _onConnectError;
      _service.onDisconnected = _onDisconnected;
      _service.onReconnectFailed = _onReconnectFailed;
      _service.connect(
        socketUrl,
        token: token,
        tokenProvider: tokenProvider,
      );
    } catch (e, st) {
      state = AsyncValue.error(e, st);
    }
  }

  void _registerListeners() {
    // offer.new / offer.cancelled arrive on the driver room (joined by the
    // server from the token). Payloads are refetched rather than trusted.
    _service.off(SocketEvents.offerNew);
    _service.on(SocketEvents.offerNew, (data) {
      if (kDebugMode) {
        debugPrint('Socket offer.new received — refreshing available jobs');
      }
      ref.invalidate(availableJobsProvider);
      ref.invalidate(earningsSummaryProvider);
    });
    _service.off(SocketEvents.offerCancelled);
    _service.on(SocketEvents.offerCancelled, (data) {
      if (kDebugMode) {
        debugPrint('Socket offer.cancelled received — refreshing available jobs');
      }
      ref.invalidate(availableJobsProvider);
      ref.invalidate(earningsSummaryProvider);
    });
    _service.off(SocketEvents.tripAssigned);
    _service.on(SocketEvents.tripAssigned, (data) {
      if (kDebugMode) {
        debugPrint('Socket trip.assigned received — refreshing jobs and trips');
      }
      final payload = SocketService.payloadOf(data);
      final orderId = payload?['orderId']?.toString();
      if (orderId != null) _service.subscribeOrder(orderId);
      ref.invalidate(availableJobsProvider);
      ref.invalidate(scheduledJobsProvider);
      ref.invalidate(activeTripsProvider);
    });
    _service.off(SocketEvents.notificationNew);
    _service.on(SocketEvents.notificationNew, (data) {
      ref.invalidate(unreadCountProvider);
      ref.invalidate(notificationListProvider);
    });
    // trip.status arrives on order rooms. It is not removed with off() here
    // because screens add their own trip.status handlers.
    _tripStatusOff?.call();
    _tripStatusOff = _service.on(SocketEvents.tripStatus, (data) {
      if (kDebugMode) {
        debugPrint('Socket trip.status — refreshing trip lists');
      }
      ref.invalidate(earningsSummaryProvider);
      ref.invalidate(walletBalanceProvider);
      ref.invalidate(activeTripsProvider);
      ref.invalidate(scheduledJobsProvider);
      ref.invalidate(tripHistoryProvider);
    });
  }

  Function()? _tripStatusOff;

  void _onReconnected() {
    state = const AsyncValue.data(null);
    _registerListeners();
    // The driver room is joined by the server from the token; nothing to join.
    // Re-sync data that went stale/queued whilst the socket (and the backing
    // transport) was down: refresh open offers/matches and earnings.
    ref.invalidate(availableJobsProvider);
    ref.invalidate(scheduledJobsProvider);
    ref.invalidate(earningsSummaryProvider);
    ref.invalidate(activeTripsProvider);
  }

  void _onConnectError(Object error) {
    state = AsyncValue.error(error, StackTrace.current);
  }

  void _onDisconnected() {
    // Socket.IO auto-reconnects. Permanent failures land in _onConnectError.
  }

  void _onReconnectFailed() {
    // Socket.IO gave up after the reconnection cap. Dispose the socket so a
    // later connect() starts clean, and surface the failure so the caller
    // forces re-authentication.
    _service.disconnect();
    state = AsyncValue.error(
      Exception('Socket reconnection failed after maximum attempts'),
      StackTrace.current,
    );
  }

  void disconnect() {
    _userId = null;
    _service.onConnected = null;
    _service.onConnectError = null;
    _service.onDisconnected = null;
    _service.onReconnectFailed = null;
    _service.disconnect();
    state = const AsyncValue.data(null);
  }
}
