/// Money helpers for the microservices API (design 8.1).
///
/// The backend sends integer santim (`...Santim`, 1 ETB = 100 santim) with
/// `currency: "ETB"`. The UI keeps working in ETB doubles, so every read goes
/// through these helpers. Old ETB field names are still accepted as a fallback.
library;

/// santim (int) -> ETB (double) for display.
double santimToEtb(num? santim) => santim == null ? 0.0 : santim / 100.0;

/// ETB (double) -> santim (int), for values the app sends.
int etbToSantim(num etb) => (etb * 100).round();

/// Reads `<key>Santim` from [json] as ETB; falls back to a legacy `<key>` ETB value.
double? etbField(Map<String, dynamic>? json, String key) {
  if (json == null) return null;
  final s = json['${key}Santim'];
  if (s is num) return santimToEtb(s);
  final legacy = json[key];
  if (legacy is num) return legacy.toDouble();
  if (legacy is String) return double.tryParse(legacy);
  return null;
}
