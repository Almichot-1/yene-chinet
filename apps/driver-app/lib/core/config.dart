/// Centralized configuration for the mobile_driver app.
/// Compile-time values from `--dart-define` flags; see `.env.example` for the
/// full set. Missing flags fall back to development defaults.
library;

/// API Gateway base URL (all REST calls go through the gateway, design 8.2).
/// Pass the deployed value at build time:
/// -dart-define=BASE_URL=https://<your-api-host>/api/v1
const String baseUrl =
    String.fromEnvironment('BASE_URL', defaultValue: 'http://localhost:3000/api/v1');

/// Realtime Gateway (Socket.IO) URL — a separate edge service (design 5.2).
/// -dart-define=SOCKET_URL=https://<your-realtime-host>
const String socketUrl =
    String.fromEnvironment('SOCKET_URL', defaultValue: 'http://localhost:3001');

/// Public origin of the gateway (BASE_URL without /api/v1), used to resolve
/// any server-relative document URL. Contract PDFs are now returned as
/// short-lived signed URLs, which are absolute and returned unchanged.
String get apiOrigin =>
    baseUrl.replaceAll(RegExp(r'/api/v1/?$'), '').replaceAll(RegExp(r'/+$'), '');

/// Resolve a possibly server-relative URL against the gateway origin.
/// Absolute URLs are returned unchanged.
String resolveDocUrl(String url) {
  if (url.trim().isEmpty) return url;
  final parsed = Uri.tryParse(url);
  if (parsed == null || parsed.hasScheme) return url;
  final base = Uri.tryParse(apiOrigin);
  if (base == null || !base.hasScheme) return url;
  return base.resolve(url.trim()).toString();
}

// File uploads use pre-signed URLs from the owning service (storage-kit):
// see ApiClient.uploadViaPresign. The old ImgBB proxy (/uploads/image) is gone.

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