import 'package:flutter/material.dart';

import '../localization/app_localizations.dart';

const _vehicleTypeKeys = <String, String>{
  'PICKUP': 'vehicle_type_pickup',
  'MINI_TRUCK': 'vehicle_type_van',
  'VAN': 'vehicle_type_van',
  'MEDIUM_TRUCK': 'vehicle_type_isuzu',
  'ISUZU': 'vehicle_type_isuzu',
  'HEAVY_TRUCK': 'vehicle_type_sino',
  'SINO_TRUCK': 'vehicle_type_sino',
};

String vehicleTypeLabel(
  BuildContext context,
  String? raw, {
  String fallbackKey = 'vehicle_default',
}) {
  if (raw == null || raw.trim().isEmpty) {
    return context.tr(fallbackKey);
  }

  final key = _vehicleTypeKeys[raw.trim().toUpperCase()];
  if (key != null) {
    return context.tr(key);
  }

  return raw;
}
