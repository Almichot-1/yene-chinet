import 'package:agent_app/core/utils.dart';
import 'package:agent_app/features/tasks/task_detail_screen.dart' show contentTypeFor;
import 'package:agent_app/features/tasks/task_models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('submit checklist (mirrors supply-service task-rules)', () {
    test('nothing uploaded -> all four required documents missing', () {
      expect(missingDocs(const []).map((d) => d.uploadType),
          ['NATIONAL_ID', 'DRIVER_LICENSE', 'VEHICLE_REGISTRATION', 'VEHICLE_INSURANCE']);
    });

    test('ownership counts as registration', () {
      final missing = missingDocs(const ['NATIONAL_ID', 'DRIVER_LICENSE', 'VEHICLE_OWNERSHIP', 'VEHICLE_INSURANCE']);
      expect(missing, isEmpty);
      expect(checklistComplete(const ['NATIONAL_ID', 'DRIVER_LICENSE', 'VEHICLE_OWNERSHIP', 'VEHICLE_INSURANCE']), isTrue);
    });

    test('inspection alone does not satisfy registration', () {
      final missing = missingDocs(const ['national_id', 'driver_license', 'VEHICLE_INSPECTION', 'VEHICLE_INSURANCE']);
      expect(missing.map((d) => d.uploadType), ['VEHICLE_REGISTRATION']);
    });
  });

  group('task states', () {
    OnboardingTask task(String s) => OnboardingTask.fromJson({'id': 't1', 'status': s});

    test('ASSIGNED can be accepted, not visited or submitted', () {
      final t = task('ASSIGNED');
      expect(t.canAccept, isTrue);
      expect(t.canVisit, isFalse);
      expect(t.canSubmit, isFalse);
    });

    test('VISITED can be visited again and submitted', () {
      final t = task('visited');
      expect(t.canVisit, isTrue);
      expect(t.canSubmit, isTrue);
    });

    test('REJECTED can be resubmitted; APPROVED is closed', () {
      expect(task('REJECTED').canSubmit, isTrue);
      expect(task('APPROVED').isOpen, isFalse);
      expect(task('APPROVED').canEditDocuments, isFalse);
    });

    test('parses visits, kyc cases and file keys', () {
      final t = OnboardingTask.fromJson({
        'id': 't2',
        'status': 'SUBMITTED',
        'driverName': 'Abebe',
        'fileIds': ['agent-tasks/t2/a.jpg'],
        'visits': [
          {'lat': 9.0, 'lng': 38.7}
        ],
        'kycCases': [
          {'type': 'DRIVER_IDENTITY', 'status': 'SUBMITTED'}
        ],
      });
      expect(t.driverName, 'Abebe');
      expect(t.fileKeys.single, 'agent-tasks/t2/a.jpg');
      expect(t.visits, hasLength(1));
      expect(t.kycCases.single['type'], 'DRIVER_IDENTITY');
    });
  });

  group('money (integer santim)', () {
    test('formats santim as ETB', () {
      expect(formatSantim(2000000), '20,000.00 ETB');
      expect(formatSantim(105), '1.05 ETB');
      expect(formatSantim(-250), '-2.50 ETB');
    });

    test('parses typed ETB into santim', () {
      expect(etbTextToSantim('150'), 15000);
      expect(etbTextToSantim('150.5'), 15050);
      expect(etbTextToSantim('1,200.25'), 120025);
      expect(etbTextToSantim('1.234'), isNull);
      expect(etbTextToSantim('abc'), isNull);
    });

    test('commission parses amountSantim', () {
      final c = Commission.fromJson({'id': 'c1', 'driverId': 'd1', 'amountSantim': 20000, 'status': 'CREATED'});
      expect(c.amountSantim, 20000);
      expect(c.currency, 'ETB');
    });
  });

  test('idempotency keys are v4 UUIDs and unique', () {
    final a = uuidV4();
    final b = uuidV4();
    expect(RegExp(r'^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$').hasMatch(a), isTrue);
    expect(a, isNot(b));
  });

  test('content type from file name', () {
    expect(contentTypeFor('IMG_1.PNG'), 'image/png');
    expect(contentTypeFor('scan.webp'), 'image/webp');
    expect(contentTypeFor('photo.jpg'), 'image/jpeg');
    expect(contentTypeFor('noext'), 'image/jpeg');
  });
}
