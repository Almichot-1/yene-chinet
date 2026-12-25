/// Abstract interface for token persistence.
///
/// Core layer depends on this abstraction — feature layer provides the implementation.
abstract class TokenStorage {
  String? get accessToken;
  String? get refreshToken;
  Map<String, dynamic>? get user;
  Future<void> saveSession({
    required Map<String, dynamic> user,
    required Map<String, dynamic> tokens,
  });
  Future<void> clear();
}
