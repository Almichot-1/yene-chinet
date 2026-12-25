import 'dart:math';

/// `Idempotency-Key` values (design 3.3 P5, 8.1): a random UUID v4 per user
/// action. The same key is reused when the same action is retried so the
/// server returns the first response instead of creating a duplicate.
final Random _rng = Random.secure();

String newIdempotencyKey() {
  final b = List<int>.generate(16, (_) => _rng.nextInt(256));
  b[6] = (b[6] & 0x0f) | 0x40; // version 4
  b[8] = (b[8] & 0x3f) | 0x80; // variant
  String h(int i) => b[i].toRadixString(16).padLeft(2, '0');
  final s = List<String>.generate(16, h).join();
  return '${s.substring(0, 8)}-${s.substring(8, 12)}-${s.substring(12, 16)}-'
      '${s.substring(16, 20)}-${s.substring(20)}';
}

/// Keeps one key per logical action (e.g. "checkout:<orderId>") for the
/// lifetime of the app session, so retries reuse it.
class IdempotencyKeys {
  final Map<String, String> _keys = {};

  String forAction(String action) => _keys.putIfAbsent(action, newIdempotencyKey);

  /// Call after the action definitely succeeded, so a later, new action gets a new key.
  void complete(String action) => _keys.remove(action);
}

final IdempotencyKeys idempotencyKeys = IdempotencyKeys();
