import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_customer/features/home/presentation/screens/truck_type.dart';

void main() {
  group('legacyTruckTypeForCategoryCode', () {
    test('maps catalog vehicle codes to legacy truck types', () {
      expect(legacyTruckTypeForCategoryCode('PICKUP'), 'PICKUP');
      expect(legacyTruckTypeForCategoryCode('VAN'), 'MINI_TRUCK');
      expect(legacyTruckTypeForCategoryCode('ISUZU'), 'MEDIUM_TRUCK');
      expect(legacyTruckTypeForCategoryCode('SINO_TRUCK'), 'HEAVY_TRUCK');
    });

    test('keeps legacy truck type values unchanged', () {
      expect(legacyTruckTypeForCategoryCode('PICKUP'), 'PICKUP');
      expect(legacyTruckTypeForCategoryCode('MINI_TRUCK'), 'MINI_TRUCK');
      expect(legacyTruckTypeForCategoryCode('MEDIUM_TRUCK'), 'MEDIUM_TRUCK');
      expect(legacyTruckTypeForCategoryCode('HEAVY_TRUCK'), 'HEAVY_TRUCK');
    });

    test('normalizes case and whitespace', () {
      expect(legacyTruckTypeForCategoryCode(' van '), 'MINI_TRUCK');
      expect(legacyTruckTypeForCategoryCode('Isuzu'), 'MEDIUM_TRUCK');
      expect(legacyTruckTypeForCategoryCode('sino_truck'), 'HEAVY_TRUCK');
    });

    test('returns unknown codes normalized', () {
      expect(legacyTruckTypeForCategoryCode(' flatbed '), 'FLATBED');
    });
  });

  group('minimum volume enforcement', () {
    test('detects loads below the minimum', () {
      expect(isBelowMinimumVolume(8, 12), isTrue);
      expect(isBelowMinimumVolume(12, 12), isFalse);
      expect(isBelowMinimumVolume(13, 12), isFalse);
      expect(isBelowMinimumVolume(0, null), isFalse);
    });

    test('blocks only for BLOCK mode', () {
      expect(blocksBelowMinimumVolume(8, 12, 'BLOCK'), isTrue);
      expect(blocksBelowMinimumVolume(8, 12, 'WARN'), isFalse);
      expect(blocksBelowMinimumVolume(8, 12, 'OFF'), isFalse);
      expect(blocksBelowMinimumVolume(12, 12, 'BLOCK'), isFalse);
    });

    test('warns only for WARN mode', () {
      expect(warnsBelowMinimumVolume(8, 12, 'WARN'), isTrue);
      expect(warnsBelowMinimumVolume(8, 12, 'BLOCK'), isFalse);
      expect(warnsBelowMinimumVolume(8, 12, 'OFF'), isFalse);
      expect(warnsBelowMinimumVolume(12, 12, 'WARN'), isFalse);
    });
  });
}
