/// Base exception for all API errors.
class ApiException implements Exception {
  final String message;
  final int? statusCode;
  final dynamic data;

  const ApiException({
    required this.message,
    this.statusCode,
    this.data,
  });

  /// Machine-readable error code from the design error body
  /// `{ "error": { "code": "OFFER_ALREADY_TAKEN", ... } }`, when present.
  String? get code {
    final d = data;
    if (d is Map) {
      final err = d['error'];
      if (err is Map && err['code'] != null) return err['code'].toString();
    }
    return null;
  }

  @override
  String toString() => 'ApiException($statusCode${code != null ? ' $code' : ''}): $message';
}

/// 401 Unauthorized — token expired or invalid.
class UnauthorizedException extends ApiException {
  const UnauthorizedException({super.message = 'Unauthorized', super.data})
      : super(statusCode: 401);
}

/// 403 Forbidden.
class ForbiddenException extends ApiException {
  const ForbiddenException({super.message = 'Forbidden', super.data})
      : super(statusCode: 403);
}

/// 404 Not Found.
class NotFoundException extends ApiException {
  const NotFoundException({super.message = 'Resource not found', super.data})
      : super(statusCode: 404);
}

/// 409 Conflict.
class ConflictException extends ApiException {
  const ConflictException({super.message = 'Conflict', super.data})
      : super(statusCode: 409);
}

/// 422 Validation Error.
class ValidationException extends ApiException {
  final Map<String, List<String>>? fieldErrors;

  const ValidationException({
    super.message = 'Validation failed',
    super.data,
    this.fieldErrors,
  }) : super(statusCode: 422);
}

/// 429 Too Many Requests.
class RateLimitException extends ApiException {
  const RateLimitException({super.message = 'Too many requests', super.data})
      : super(statusCode: 429);
}

/// Network or connection error (no internet, DNS failure, timeout).
class NetworkException extends ApiException {
  const NetworkException({super.message = 'Network error', super.data});
}

/// Generic server error (5xx).
class ServerException extends ApiException {
  const ServerException({super.message = 'Server error', super.statusCode, super.data});
}
