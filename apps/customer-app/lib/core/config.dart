/// Centralized configuration for the mobile_customer app.
/// Compile-time values from `--dart-define` flags; see `.env.example` for the
/// full set. Missing flags fall back to development defaults.
library;

/// API Gateway base URL (design 8.2: every REST call goes through the gateway).
/// Pass the deployed value at build time:
/// -dart-define=BASE_URL=https://api.example.com/api/v1
const String baseUrl =
    String.fromEnvironment('BASE_URL', defaultValue: 'http://localhost:3000/api/v1');

/// Realtime Gateway (Socket.IO) URL. It is a separate service/origin from the
/// API Gateway (design 5.2), so it is configured on its own.
/// -dart-define=SOCKET_URL=https://realtime.example.com
const String socketUrl =
    String.fromEnvironment('SOCKET_URL', defaultValue: 'http://localhost:3001');

/// Origin of the API Gateway (scheme + host + port), used to resolve
/// server-relative URLs.
String get apiOrigin => baseUrl
    .replaceAll(RegExp(r'/api/v1/?$'), '')
    .replaceAll(RegExp(r'/+$'), '');

/// Resolve a possibly server-relative URL against the API Gateway origin.
/// Absolute URLs (e.g. pre-signed object-storage URLs) are returned unchanged.
String resolveDocUrl(String url) {
  if (url.trim().isEmpty) return url;
  final parsed = Uri.tryParse(url);
  if (parsed == null || parsed.hasScheme) return url;
  final base = Uri.tryParse(apiOrigin);
  if (base == null || !base.hasScheme) return url;
  return base.resolve(url.trim()).toString();
}

/// GebetaMap API key for map tiles, direction, and geocoding.
/// Pass a restricted production key at build time:
/// -dart-define=GEBETAMAP_API_KEY=...
const String gebetamapApiKey =
    String.fromEnvironment('GEBETAMAP_API_KEY', defaultValue: '');

/// GebetaMap raster tile URL template.
String get gebetamapTileUrl =>
    'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

/// GebetaMap Direction API URL.
String get gebetamapDirectionUrl =>
    'https://mapapi.gebeta.app/api/route/direction';

/// GebetaMap Geocoding API URL.
String get gebetamapGeocodeUrl =>
    'https://mapapi.gebeta.app/api/geocode';

/// Enable scheduled shipment feature (default: false).
/// When enabled, shipment creation with pickupSchedule >= 3 hours away
/// enters the scheduled flow (scheduleType "scheduled").
/// When disabled, all pickupSchedule values are treated as instant.
const bool scheduledShipmentEnabled =
    bool.fromEnvironment('SCHEDULED_SHIPMENT_ENABLED', defaultValue: false);