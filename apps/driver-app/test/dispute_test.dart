import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:mobile_driver/core/api_exceptions.dart';
import 'package:mobile_driver/features/disputes/data/dispute_repository.dart';
import 'package:mobile_driver/features/disputes/providers/dispute_provider.dart';

/// The exact allowlist in `trip.validation.ts` (`DISPUTE_REASONS`). Any drift
/// here means the server rejects every dispute with 422, so it is pinned.
const List<String> backendDisputeReasons = [
  'payment',
  'service',
  'damage',
  'other',
];

void main() {
  group('DisputeReason', () {
    test('keys match the backend allowlist exactly', () {
      expect(
        DisputeReason.values.map((r) => r.key).toList(),
        backendDisputeReasons,
      );
    });

    test('no key is a display label', () {
      for (final reason in DisputeReason.values) {
        expect(reason.key, reason.key.toLowerCase());
        expect(backendDisputeReasons, contains(reason.key));
      }
    });
  });

  group('buildDisputeBody', () {
    test('sends the category key as reason, never the display label', () {
      final body = buildDisputeBody(
        reason: DisputeReason.payment,
        description: 'Payout never arrived',
      );

      expect(body['reason'], 'payment');
    });

    test('sends the free text as description, not packed into reason', () {
      final body = buildDisputeBody(
        reason: DisputeReason.damage,
        description: 'Cargo was damaged in transit',
      );

      expect(body['reason'], 'damage');
      expect(body['description'], 'Cargo was damaged in transit');
      expect(body['reason'], isNot(contains('Cargo')));
    });

    test('omits description when empty so the optional field stays absent', () {
      for (final blank in [null, '', '   ']) {
        final body = buildDisputeBody(
          reason: DisputeReason.other,
          description: blank,
        );
        expect(body.containsKey('description'), isFalse);
      }
    });

    test('trims the description before sending', () {
      final body = buildDisputeBody(
        reason: DisputeReason.service,
        description: '  waited a long time  ',
      );

      expect(body['description'], 'waited a long time');
    });

    test('every reason produces a body the backend accepts', () {
      for (final reason in DisputeReason.values) {
        final body = buildDisputeBody(
          reason: reason,
          description: 'long enough to pass validation',
        );

        expect(backendDisputeReasons, contains(body['reason']));
        expect((body['description'] as String).length, greaterThanOrEqualTo(5));
      }
    });
  });

  group('DisputeSubmitState.failureFor', () {
    test('409 duplicate maps to alreadyOpen', () {
      expect(
        DisputeSubmitState.failureFor(
          const ConflictException(message: 'You already have an open dispute.'),
        ),
        DisputeFailure.alreadyOpen,
      );
    });

    test('410 closed window maps to windowClosed', () {
      expect(
        DisputeSubmitState.failureFor(
          const ApiException(
            message: 'The 2-day dispute window has closed.',
            statusCode: 410,
          ),
        ),
        DisputeFailure.windowClosed,
      );
    });

    test('403 non-party maps to notYourTrip', () {
      expect(
        DisputeSubmitState.failureFor(
          const ForbiddenException(message: 'You are not part of this trip'),
        ),
        DisputeFailure.notYourTrip,
      );
    });

    test('422 maps to invalid', () {
      expect(
        DisputeSubmitState.failureFor(
          const ValidationException(message: 'Validation failed'),
        ),
        DisputeFailure.invalid,
      );
    });

    test('unknown status maps to unknown, not a transport failure', () {
      expect(
        DisputeSubmitState.failureFor(
          const ServerException(message: 'Server error', statusCode: 500),
        ),
        DisputeFailure.unknown,
      );
    });

    test('non-API errors map to network so a retry is offered', () {
      expect(
        DisputeSubmitState.failureFor(Exception('boom')),
        DisputeFailure.network,
      );
    });

    test('maps by status code, not by the English server message', () {
      // The driver UI must never show a raw English string.
      expect(
        DisputeSubmitState.failureFor(
          const ConflictException(message: 'conflit terrible在任何语言'),
        ),
        DisputeFailure.alreadyOpen,
      );
    });
  });

  group('translation coverage', () {
    const locales = ['en', 'am', 'om', 'ti'];

    Map<String, dynamic> load(String locale) {
      final raw = File('assets/translations/$locale.json').readAsStringSync();
      return json.decode(raw) as Map<String, dynamic>;
    }

    test('every reason key has a label in all locales', () {
      for (final locale in locales) {
        final translations = load(locale);
        for (final reason in DisputeReason.values) {
          final key = 'dispute_reason_${reason.key}';
          expect(
            translations.containsKey(key),
            isTrue,
            reason: '$locale is missing $key',
          );
          expect(translations[key], isA<String>());
          expect((translations[key] as String).trim(), isNotEmpty);
        }
      }
    });

    test('every failure key has copy in all locales', () {
      const failureKeys = [
        'dispute_error_already_open',
        'dispute_error_window_closed',
        'dispute_error_not_your_trip',
        'dispute_error_invalid',
        'dispute_error_unknown',
        'common_check_connection',
        'common_error',
        'dispute_description_too_short',
      ];

      for (final locale in locales) {
        final translations = load(locale);
        for (final key in failureKeys) {
          expect(
            translations.containsKey(key),
            isTrue,
            reason: '$locale is missing $key',
          );
          expect((translations[key] as String).trim(), isNotEmpty);
        }
      }
    });

    test('every trip-picker key has copy in all locales', () {
      const pickerKeys = [
        'dispute_picker_title',
        'dispute_picker_hint',
        'dispute_picker_selected',
        'dispute_picker_change',
        'dispute_picker_empty_title',
        'dispute_picker_empty_desc',
      ];

      for (final locale in locales) {
        final translations = load(locale);
        for (final key in pickerKeys) {
          expect(
            translations.containsKey(key),
            isTrue,
            reason: '$locale is missing $key',
          );
          expect((translations[key] as String).trim(), isNotEmpty);
        }
      }
    });

    test('the removed active-trip-only key stays removed', () {
      // The form is no longer gated on `activeTripProvider`, so the dead-end
      // message must not linger and mislead a driver reading the strings.
      for (final locale in locales) {
        expect(
          load(locale).containsKey('dispute_no_active_trip'),
          isFalse,
          reason: '$locale still carries the dead dispute_no_active_trip key',
        );
      }
    });

    test('locales stay key-aligned with English', () {
      final english = load('en').keys.toSet();
      for (final locale in locales.where((l) => l != 'en')) {
        final keys = load(locale).keys.toSet();
        expect(
          keys.difference(english),
          isEmpty,
          reason: '$locale has keys English does not',
        );
        expect(
          english.difference(keys),
          isEmpty,
          reason: '$locale is missing keys English has',
        );
      }
    });
  });
}
