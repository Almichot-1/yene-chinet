import 'package:flutter/widgets.dart';

import 'api_client.dart';
import 'token_storage.dart';

/// Thrown when a non-agent account logs in to the agent app.
class NotAnAgentException implements Exception {
  const NotAnAgentException();
}

/// App-wide session: tokens, the logged-in agent, and the API client.
class Session extends ChangeNotifier {
  final TokenStorage storage;
  late final ApiClient api;
  bool _ready = false;

  Session({TokenStorage? storage}) : storage = storage ?? TokenStorage() {
    api = ApiClient(storage: this.storage, onSessionExpired: _expired);
  }

  bool get ready => _ready;
  bool get loggedIn => storage.accessToken != null && isAgent(storage.user);
  Map<String, dynamic>? get user => storage.user;
  String get fullName => storage.user?['fullName']?.toString() ?? '';
  String get userId => storage.user?['id']?.toString() ?? '';

  static bool isAgent(Map<String, dynamic>? user) => user != null && user['role']?.toString() == 'AGENT';

  Future<void> bootstrap() async {
    await storage.init();
    if (storage.accessToken != null && !isAgent(storage.user)) {
      await storage.clear();
    }
    _ready = true;
    notifyListeners();
  }

  /// POST /auth/login {phone, password}. Only AGENT accounts may use this app.
  Future<void> login(String phone, String password) async {
    final data = await api.post('/auth/login', body: {'phone': phone.trim(), 'password': password}, noAuth: true);
    final map = Map<String, dynamic>.from(data as Map);
    final user = map['user'] is Map ? Map<String, dynamic>.from(map['user'] as Map) : null;
    if (!isAgent(user)) {
      // Do not keep a session for other roles.
      await _revoke(map);
      throw const NotAnAgentException();
    }
    await storage.saveSession(map);
    notifyListeners();
  }

  Future<void> _revoke(Map<String, dynamic> loginData) async {
    final tokens = loginData['tokens'];
    final refresh = tokens is Map && tokens['refresh'] is Map ? (tokens['refresh'] as Map)['token']?.toString() : null;
    final access = tokens is Map && tokens['access'] is Map ? (tokens['access'] as Map)['token']?.toString() : null;
    if (refresh == null || access == null) return;
    try {
      await api.post('/auth/logout', body: {'refreshToken': refresh}, headers: {'Authorization': 'Bearer $access'}, noAuth: true);
    } catch (_) {}
  }

  Future<void> logout() async {
    try {
      await api.post('/auth/logout', body: {'refreshToken': storage.refreshToken});
    } catch (_) {
      // Logout is best-effort; the local session is cleared anyway.
    }
    await storage.clear();
    notifyListeners();
  }

  void _expired() => notifyListeners();
}

/// Makes the [Session] available to the widget tree.
class SessionScope extends InheritedNotifier<Session> {
  const SessionScope({super.key, required Session session, required super.child}) : super(notifier: session);

  static Session of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<SessionScope>();
    assert(scope != null, 'SessionScope not found');
    return scope!.notifier!;
  }

  /// Read without subscribing to changes (for callbacks).
  static Session read(BuildContext context) {
    final element = context.getElementForInheritedWidgetOfExactType<SessionScope>();
    return (element!.widget as SessionScope).notifier!;
  }
}
