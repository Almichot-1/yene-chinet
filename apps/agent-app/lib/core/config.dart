/// Compile-time configuration for the agent app (pass with --dart-define).
library;

/// API Gateway base URL. All REST calls go through it (design 8.2).
/// Android emulator: --dart-define=BASE_URL=http://10.0.2.2:3000/api/v1
const String baseUrl =
    String.fromEnvironment('BASE_URL', defaultValue: 'http://localhost:3000/api/v1');

/// Request timeout for API calls.
const Duration apiTimeout = Duration(seconds: 20);
