import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/config.dart';
import '../core/socket_events.dart';
import '../services/socket_service.dart';

final socketServiceProvider = Provider<SocketService>((ref) {
  return SocketService();
});

final socketProvider = NotifierProvider<SocketNotifier, AsyncValue<void>>(
  SocketNotifier.new,
);

class SocketNotifier extends Notifier<AsyncValue<void>> {
  SocketService get _service => ref.read(socketServiceProvider);

  @override
  AsyncValue<void> build() {
    ref.onDispose(() => _service.disconnect());
    return const AsyncValue.data(null);
  }

  Future<void> connect({
    required String token,
    SocketTokenProvider? tokenProvider,
  }) async {
    state = const AsyncValue.loading();
    try {
      _service.disconnect();
      _service.onConnected = _onConnected;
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

  void _onNotificationNew(dynamic data) {
    if (kDebugMode) debugPrint('Socket notification.new received: $data');
  }

  void _registerListeners() {
    _service.off(SocketEvents.notificationNew, _onNotificationNew);
    _service.on(SocketEvents.notificationNew, _onNotificationNew);
  }

  /// Subscribes to `order:{id}` (order.status, trip.status, trip.location).
  /// Replaces the old `join shipment:<id>` room.
  void joinShipmentRoom(String shipmentId) => _service.subscribeOrder(shipmentId);

  void leaveShipmentRoom(String shipmentId) => _service.unsubscribeOrder(shipmentId);

  void _onConnectError(Object error) {
    state = AsyncValue.error(error, StackTrace.current);
  }

  void _onConnected() {
    state = const AsyncValue.data(null);
    _registerListeners();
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
    _service.onConnected = null;
    _service.onConnectError = null;
    _service.onDisconnected = null;
    _service.onReconnectFailed = null;
    _service.disconnect();
    state = const AsyncValue.data(null);
  }

  /// Trip events are delivered to the order room now (design 5.2), so a trip
  /// is followed through its order.
  void subscribeOrder(String orderId) => _service.subscribeOrder(orderId);

  void unsubscribeOrder(String orderId) => _service.unsubscribeOrder(orderId);
}
