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
