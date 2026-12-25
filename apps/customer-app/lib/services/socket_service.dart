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
  /// Orders this client subscribed to; re-sent after every reconnect.
  final Set<String> _subscribedOrders = {};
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
        for (final orderId in _subscribedOrders) {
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
    _subscribedOrders.clear();
  }

  /// Joins the `order:{orderId}` room (server checks the order belongs to us).
  void subscribeOrder(String orderId) {
    if (orderId.isEmpty) return;
    _subscribedOrders.add(orderId);
    _socket?.emit(SocketEvents.subscribeOrder, {'orderId': orderId});
  }

  void unsubscribeOrder(String orderId) {
    if (!_subscribedOrders.remove(orderId)) return;
    _socket?.emit(SocketEvents.unsubscribeOrder, {'orderId': orderId});
  }

  void emit(String event, [dynamic data]) => _socket?.emit(event, data);

  /// Unwraps the realtime envelope `{ eventId, type, timestamp, payload }`.
  static dynamic unwrap(dynamic data) {
    if (data is Map && data.containsKey('payload') && data.containsKey('type')) {
      return data['payload'];
    }
    return data;
  }

  final Map<dynamic Function(dynamic), dynamic Function(dynamic)> _wrapped = {};

  /// Registers [handler] for [event]; the handler receives the payload map.
  Function()? on(String event, dynamic Function(dynamic data) handler) {
    dynamic wrapper(dynamic data) => handler(unwrap(data));
    _wrapped[handler] = wrapper;
    final socket = _socket;
    if (socket == null) return null;
    socket.on(event, wrapper);
    return () {
      socket.off(event, wrapper);
      _wrapped.remove(handler);
    };
  }

  /// Removes [handler] (or every handler for [event] when omitted).
  void off(String event, [dynamic Function(dynamic data)? handler]) {
    if (handler == null) {
      _socket?.off(event);
      return;
    }
    final wrapper = _wrapped.remove(handler);
    _socket?.off(event, wrapper ?? handler);
  }
}
