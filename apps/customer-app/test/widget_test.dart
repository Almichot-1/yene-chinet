import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:mobile_customer/core/localization/app_localizations.dart';
import 'package:mobile_customer/features/home/models/shipment.dart';

void main() {
  group('Shipment.normalizeStatus', () {
    test('maps backend snake_case statuses to display strings', () {
      expect(Shipment.normalizeStatus('driver_assigned'), 'driver assigned');
      expect(Shipment.normalizeStatus('in_transit'), 'in transit');
      expect(Shipment.normalizeStatus('matching_failed'), 'no driver found');
      expect(Shipment.normalizeStatus('pending'), 'pending');
      expect(Shipment.normalizeStatus('delivered'), 'delivered');
    });

    test('is case and whitespace insensitive', () {
      expect(
        Shipment.normalizeStatus('  DRIVER_ASSIGNED  '),
        'driver assigned',
      );
      expect(Shipment.normalizeStatus('Matching_Failed'), 'no driver found');
    });

    test('returns the input for unknown statuses', () {
      expect(Shipment.normalizeStatus('custom_status'), 'custom_status');
    });
  });

  group('Shipment status helpers', () {
    Shipment buildShipment({String? status, String? scheduleType}) {
      return Shipment(
        id: 'SHP-1',
        origin: 'Origin',
        destination: 'Destination',
        status: status ?? 'pending',
        date: DateTime(2026, 1, 1),
        driverName: 'Driver',
        truckType: 'Box Truck',
        amount: '5,000 ETB',
        scheduleType: scheduleType,
      );
    }

    test('isScheduled reflects scheduleType', () {
      expect(buildShipment(scheduleType: 'scheduled').isScheduled, isTrue);
      expect(buildShipment().isScheduled, isFalse);
    });

    test('isPendingScheduled requires scheduled type and status', () {
      expect(
        buildShipment(
          status: 'scheduled',
          scheduleType: 'scheduled',
        ).isPendingScheduled,
        isTrue,
      );
      expect(
        buildShipment(
          status: 'pending',
          scheduleType: 'scheduled',
        ).isPendingScheduled,
        isFalse,
      );
    });

    test('isInTransit and isDelivered', () {
      expect(buildShipment(status: 'in_transit').isInTransit, isTrue);
      expect(buildShipment(status: 'delivered').isDelivered, isTrue);
    });
  });

  group('AppLocalizations fallback', () {
    test('returns the key when translation is missing', () {
      const l10n = AppLocalizations(Locale('en'), <String, String>{});
      expect(l10n.t('missing.key'), 'missing.key');
    });

    test('returns the translation when present', () {
      const l10n = AppLocalizations(Locale('en'), <String, String>{
        'home.welcome': 'Welcome',
      });
      expect(l10n.t('home.welcome'), 'Welcome');
      expect(l10n.t('missing.key'), 'missing.key');
    });

    test('falls back to the fallback map for missing keys', () {
      const l10n = AppLocalizations(
        Locale('am'),
        <String, String>{'home.welcome': 'እንኳን ደህና መጡ'},
        <String, String>{'home.subtitle': 'Your Swift Logistics Hub'},
      );
      expect(l10n.t('home.welcome'), 'እንኳን ደህና መጡ');
      expect(l10n.t('home.subtitle'), 'Your Swift Logistics Hub');
    });
  });
}
