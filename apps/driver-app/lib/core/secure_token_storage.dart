import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'token_storage.dart';

class SecureTokenStorage implements TokenStorage {
  static const _accessTokenKey = 'auth_access_token';
  static const _refreshTokenKey = 'auth_refresh_token';
  static const _userKey = 'auth_user';

  final FlutterSecureStorage _storage;

  String? _cachedAccessToken;
  String? _cachedRefreshToken;
  Map<String, dynamic>? _cachedUser;

  SecureTokenStorage()
      : _storage = const FlutterSecureStorage(
          aOptions: AndroidOptions(encryptedSharedPreferences: true),
        );

  Future<void> init() async {
    _cachedAccessToken = await _storage.read(key: _accessTokenKey);
    _cachedRefreshToken = await _storage.read(key: _refreshTokenKey);
    final rawUser = await _storage.read(key: _userKey);
    if (rawUser != null && rawUser.isNotEmpty) {
      final decoded = jsonDecode(rawUser);
      if (decoded is Map<String, dynamic>) {
        _cachedUser = decoded;
      }
    }
  }

  @override
  String? get accessToken => _cachedAccessToken;

  @override
  String? get refreshToken => _cachedRefreshToken;

  @override
  Map<String, dynamic>? get user => _cachedUser;

  @override
  Future<void> saveSession({
    required Map<String, dynamic> user,
    required Map<String, dynamic> tokens,
  }) async {
    final accessToken = tokens['access']?['token']?.toString();
    final refreshToken = tokens['refresh']?['token']?.toString();

    // Safety net: if no user data was provided and we have existing data
    // in the underlying storage, preserve it rather than overwriting with empty.
    Map<String, dynamic> userToSave = user;
    if (userToSave.isEmpty && _cachedUser == null) {
      final rawUser = await _storage.read(key: _userKey);
      if (rawUser != null && rawUser.isNotEmpty) {
        final decoded = jsonDecode(rawUser);
        if (decoded is Map<String, dynamic>) {
          userToSave = decoded;
        }
      }
    }

    final writes = <Future<void>>[];
    if (userToSave.isNotEmpty) {
      writes.add(_storage.write(key: _userKey, value: jsonEncode(userToSave)));
    }
    if (accessToken != null && accessToken.isNotEmpty) {
      writes.add(_storage.write(key: _accessTokenKey, value: accessToken));
    }
    if (refreshToken != null && refreshToken.isNotEmpty) {
      writes.add(_storage.write(key: _refreshTokenKey, value: refreshToken));
    }

    if (writes.isEmpty) return;

    try {
      await Future.wait(writes);
    } catch (_) {
      // Write failed — don't update the cache; the stale cache is safer
      // than a partial write that diverges from the underlying storage.
      return;
    }

    if (userToSave.isNotEmpty) _cachedUser = userToSave;
    if (accessToken != null && accessToken.isNotEmpty) _cachedAccessToken = accessToken;
    if (refreshToken != null && refreshToken.isNotEmpty) _cachedRefreshToken = refreshToken;
  }

  @override
  Future<void> clear() async {
    await Future.wait([
      _storage.delete(key: _accessTokenKey),
      _storage.delete(key: _refreshTokenKey),
      _storage.delete(key: _userKey),
    ]);
    _cachedAccessToken = null;
    _cachedRefreshToken = null;
    _cachedUser = null;
  }
}
