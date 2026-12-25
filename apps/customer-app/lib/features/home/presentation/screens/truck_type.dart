import 'package:flutter/material.dart';

String legacyTruckTypeForCategoryCode(String code) {
  final normalized = code.trim().toUpperCase();
  if (normalized.contains('PICKUP')) return 'PICKUP';
  if (normalized.contains('VAN') || normalized.contains('MINI')) {
    return 'MINI_TRUCK';
  }
  if (normalized.contains('ISUZU') || normalized.contains('MEDIUM')) {
    return 'MEDIUM_TRUCK';
  }
  if (normalized.contains('SINO') || normalized.contains('HEAVY')) {
    return 'HEAVY_TRUCK';
  }
  return normalized;
}

bool isBelowMinimumVolume(double volumeM3, double? minimumVolumeM3) {
  return minimumVolumeM3 != null && volumeM3 < minimumVolumeM3;
}

bool blocksBelowMinimumVolume(
  double volumeM3,
  double? minimumVolumeM3,
  String enforcement,
) {
  return enforcement.toUpperCase() == 'BLOCK' &&
      isBelowMinimumVolume(volumeM3, minimumVolumeM3);
}

bool warnsBelowMinimumVolume(
  double volumeM3,
  double? minimumVolumeM3,
  String enforcement,
) {
  return enforcement.toUpperCase() == 'WARN' &&
      isBelowMinimumVolume(volumeM3, minimumVolumeM3);
}

class TruckType {
  final String id;
  final String value;
  final String title;
  final String titleKey;
  final String subtitle;
  final String subtitleKey;
  final String imagePath;
  final IconData icon;
  final double? minimumVolumeM3;
  final String minimumVolumeEnforcement;

  const TruckType({
    required this.id,
    required this.value,
    required this.title,
    required this.titleKey,
    required this.subtitle,
    required this.subtitleKey,
    required this.imagePath,
    required this.icon,
    this.minimumVolumeM3,
    this.minimumVolumeEnforcement = 'BLOCK',
  });
}
