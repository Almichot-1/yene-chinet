import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Session storage in the platform keystore (same keys as the driver app).
class TokenStorage {
  static const _accessKey = 'auth_access_token';
  static const _refreshKey = 'auth_refresh_token';
  static const _userKey = 'auth_user';
  static const _taskDocsKey = 'agent_task_docs';

  final FlutterSecureStorage _storage;

  String? _access;
  String? _refresh;
  Map<String, dynamic>? _user;

  TokenStorage({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(aOptions: AndroidOptions(encryptedSharedPreferences: true));

  String? get accessToken => _access;
  String? get refreshToken => _refresh;
  Map<String, dynamic>? get user => _user;

  Future<void> init() async {
    _access = await _storage.read(key: _accessKey);
    _refresh = await _storage.read(key: _refreshKey);
    final raw = await _storage.read(key: _userKey);
    if (raw != null && raw.isNotEmpty) {
      final decoded = jsonDecode(raw);
      if (decoded is Map<String, dynamic>) _user = decoded;
    }
  }

  /// Saves `{user, tokens: {access: {token}, refresh: {token}}}` from /auth/login or /auth/refresh.
  Future<void> saveSession(Map<String, dynamic> data) async {
    final tokens = data['tokens'];
    final access = tokens is Map && tokens['access'] is Map ? (tokens['access'] as Map)['token']?.toString() : null;
    final refresh = tokens is Map && tokens['refresh'] is Map ? (tokens['refresh'] as Map)['token']?.toString() : null;
    final user = data['user'];
    if (access != null && access.isNotEmpty) {
      await _storage.write(key: _accessKey, value: access);
      _access = access;
    }
    if (refresh != null && refresh.isNotEmpty) {
      await _storage.write(key: _refreshKey, value: refresh);
      _refresh = refresh;
    }
    if (user is Map<String, dynamic>) {
      await _storage.write(key: _userKey, value: jsonEncode(user));
      _user = user;
    }
  }

  Future<void> clear() async {
    await Future.wait([
      _storage.delete(key: _accessKey),
      _storage.delete(key: _refreshKey),
      _storage.delete(key: _userKey),
    ]);
    _access = null;
    _refresh = null;
    _user = null;
  }

  /// Document types already linked per task (the API stores only file keys on the task).
  Future<Map<String, List<String>>> readTaskDocs() async {
    final raw = await _storage.read(key: _taskDocsKey);
    if (raw == null || raw.isEmpty) return {};
    final decoded = jsonDecode(raw);
    if (decoded is! Map) return {};
    return decoded.map((k, v) => MapEntry(k.toString(), (v as List).map((e) => e.toString()).toList()));
  }

  Future<void> writeTaskDocs(Map<String, List<String>> value) =>
      _storage.write(key: _taskDocsKey, value: jsonEncode(value));
}
