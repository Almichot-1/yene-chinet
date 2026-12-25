/// Helpers for screens that call the gateway with package:http directly.
///
/// Success: `{ "success": true, "data": ..., "message": "..." }`
/// Error:   `{ "error": { "code", "message", "details", "requestId" } }`
library;

/// Human message from either envelope (success `message` or `error.message`).
String? envelopeMessage(Map<String, dynamic> body) {
  final err = body['error'];
  if (err is Map && err['message'] != null) return err['message'].toString();
  return body['message']?.toString();
}

/// Machine code from the error envelope, e.g. `OTP_INVALID`.
String? envelopeErrorCode(Map<String, dynamic> body) {
  final err = body['error'];
  if (err is Map) return err['code']?.toString();
  return null;
}
