import 'package:flutter/foundation.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import '../core/socket_events.dart';

typedef SocketTokenProvider = Future<String?> Function();

class SocketService {
  io.Socket? _socket;
  void Function()? onConnected;
  void Function(Object error)? onConnectError;
  void Function()? onDisconnected;
  void Function()? onReconnectFailed;
  SocketTokenProvider? tokenProvider;
  /// Order rooms requested with `subscribe.order` (re-sent after reconnect).
  final Set<String> _orderSubscriptions = {};
  String? _currentToken;

  bool get isConnected => _socket?.connected ?? false;

  void connect(
    String url, {
    required String token,
    SocketTokenProvider? tokenProvider,
  }) {
    if (_socket != null) {
      if (_socket!.connected) return;
      _socket!.dispose();
    }

    _currentToken = token;
    this.tokenProvider = tokenProvider;

    dynamic authPayload;
    if (tokenProvider != null) {
      authPayload = (dynamic cb) async {
        try {
          final freshToken = await tokenProvider().timeout(
            const Duration(seconds: 4),
            onTimeout: () => _currentToken,
          );
          if (freshToken != null && freshToken.isNotEmpty) {
            _currentToken = freshToken;
          }
        } catch (e) {
          if (kDebugMode) debugPrint('Socket auth token fetch error: $e');
        }
        if (cb is Function) {
          cb({'token': _currentToken});
        }
      };
    } else {
      authPayload = {'token': token};
    }

    _socket = io.io(url, <String, dynamic>{
      'transports': ['websocket'],
      'auth': authPayload,
      'autoConnect': true,
      'reconnection': true,
      'reconnectionAttempts': 6,
      'reconnectionDelay': 1000,
      'reconnectionDelayMax': 5000,
    });

    _socket!
      ..onConnect((_) {
        for (final orderId in _orderSubscriptions) {
          _socket?.emit(SocketEvents.subscribeOrder, {'orderId': orderId});
        }
        onConnected?.call();
      })
      ..onConnectError((data) {
        final err =
            data is Object ? data : Exception('Socket connection error');
        if (tokenProvider != null) {
          final errStr = err.toString().toLowerCase();
          if (errStr.contains('token') ||
              errStr.contains('auth') ||
              errStr.contains('expired')) {
            tokenProvider().then((fresh) {
              if (fresh != null && fresh.isNotEmpty) {
                _currentToken = fresh;
              }
            }).catchError((_) {});
          }
        }
        onConnectError?.call(err);
      })
      ..onDisconnect((_) => onDisconnected?.call());

    if (tokenProvider != null) {
      _socket!.io.on('reconnect_attempt', (_) async {
        try {
          final freshToken = await tokenProvider().timeout(
            const Duration(seconds: 4),
            onTimeout: () => null,
          );
          if (freshToken != null && freshToken.isNotEmpty) {
            _currentToken = freshToken;
          }
        } catch (e) {
          if (kDebugMode) {
            debugPrint('Socket reconnect_attempt token refresh error: $e');
          }
        }
      });
    }

    _socket!.io.on('reconnect_failed', (_) => onReconnectFailed?.call());
  }

  void updateToken(String newToken) {
    _currentToken = newToken;
    if (_socket != null && _socket!.auth is! Function) {
      _socket!.auth = {'token': newToken};
    }
  }

  void disconnect() {
    if (_socket != null) {
      _socket!.dispose();
      _socket = null;
    }
    _orderSubscriptions.clear();
  }

  /// Ask the Realtime Gateway for the `order:<orderId>` room. The server checks
  /// that this driver is assigned to the order before joining.
  void subscribeOrder(String orderId) {
    if (orderId.isEmpty) return;
    _orderSubscriptions.add(orderId);
    _socket?.emit(SocketEvents.subscribeOrder, {'orderId': orderId});
  }

  void unsubscribeOrder(String orderId) {
    _orderSubscriptions.remove(orderId);
    _socket?.emit(SocketEvents.unsubscribeOrder, {'orderId': orderId});
  }

  /// Unwraps `{ eventId, type, timestamp, payload }` and returns the payload map.
  static Map<String, dynamic>? payloadOf(dynamic data) {
    if (data is! Map) return null;
    final inner = data['payload'];
    if (inner is Map) return Map<String, dynamic>.from(inner);
    return Map<String, dynamic>.from(data);
  }

  void emit(String event, [dynamic data]) => _socket?.emit(event, data);

  Function()? on(String event, dynamic Function(dynamic data) handler) =>
      _socket?.on(event, handler);

  void off(String event, [dynamic Function(dynamic data)? handler]) =>
      _socket?.off(event, handler);
}
