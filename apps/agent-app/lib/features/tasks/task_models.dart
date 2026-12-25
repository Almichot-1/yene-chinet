/// Onboarding task and document checklist (design 4.3, 5.5 agent module).

/// Task states from supply-service: ASSIGNED -> ACCEPTED -> VISITED -> SUBMITTED -> APPROVED | REJECTED (+ CANCELLED).
class OnboardingTask {
  final String id;
  final String status;
  final String? driverId;
  final String? driverName;
  final String? notes;
  final List<String> fileKeys;
  final List<Map<String, dynamic>> visits;
  final List<Map<String, dynamic>> kycCases;
  final String? createdAt;

  const OnboardingTask({
    required this.id,
    required this.status,
    this.driverId,
    this.driverName,
    this.notes,
    this.fileKeys = const [],
    this.visits = const [],
    this.kycCases = const [],
    this.createdAt,
  });

  factory OnboardingTask.fromJson(Map<String, dynamic> j) {
    List<Map<String, dynamic>> maps(Object? v) =>
        v is List ? v.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList() : const [];
    return OnboardingTask(
      id: j['id']?.toString() ?? '',
      status: (j['status']?.toString() ?? 'ASSIGNED').toUpperCase(),
      driverId: j['driverId']?.toString(),
      driverName: j['driverName']?.toString(),
      notes: j['notes']?.toString(),
      fileKeys: j['fileIds'] is List ? (j['fileIds'] as List).map((e) => e.toString()).toList() : const [],
      visits: maps(j['visits']),
      kycCases: maps(j['kycCases']),
      createdAt: j['createdAt']?.toString(),
    );
  }

  bool get canAccept => status == 'ASSIGNED';
  bool get canVisit => status == 'ACCEPTED' || status == 'VISITED';
  bool get canEditDocuments => status == 'ACCEPTED' || status == 'VISITED' || status == 'REJECTED' || status == 'SUBMITTED';
  bool get canSubmit => status == 'ACCEPTED' || status == 'VISITED' || status == 'REJECTED';
  bool get isOpen => const ['ASSIGNED', 'ACCEPTED', 'VISITED', 'SUBMITTED'].contains(status);
}

/// One required item of the submit checklist. Any of [anyOf] satisfies it.
class RequiredDoc {
  final String labelKey;
  final String uploadType;
  final List<String> anyOf;
  const RequiredDoc(this.labelKey, this.uploadType, this.anyOf);
}

/// Mirrors supply-service task-rules.ts: "A task cannot be submitted without: driver identity
/// document, licence, vehicle registration, and insurance."
const List<RequiredDoc> requiredTaskDocs = [
  RequiredDoc('doc_national_id', 'NATIONAL_ID', ['NATIONAL_ID']),
  RequiredDoc('doc_driver_license', 'DRIVER_LICENSE', ['DRIVER_LICENSE']),
  RequiredDoc('doc_vehicle_registration', 'VEHICLE_REGISTRATION', ['VEHICLE_REGISTRATION', 'VEHICLE_OWNERSHIP']),
  RequiredDoc('doc_vehicle_insurance', 'VEHICLE_INSURANCE', ['VEHICLE_INSURANCE']),
];

/// All document types the agent can upload for a task (supply DOC_TYPES minus PROFILE_PHOTO/OTHER).
const List<String> uploadableDocTypes = [
  'NATIONAL_ID',
  'DRIVER_LICENSE',
  'VEHICLE_REGISTRATION',
  'VEHICLE_OWNERSHIP',
  'VEHICLE_INSPECTION',
  'VEHICLE_INSURANCE',
];

/// Labels of the required documents that are still missing.
List<RequiredDoc> missingDocs(Iterable<String> uploadedTypes) {
  final set = uploadedTypes.map((e) => e.toUpperCase()).toSet();
  return requiredTaskDocs.where((r) => !r.anyOf.any(set.contains)).toList();
}

bool checklistComplete(Iterable<String> uploadedTypes) => missingDocs(uploadedTypes).isEmpty;

/// Agent commission row (supply `commissions` table). Amounts are integer santim.
class Commission {
  final String id;
  final String driverId;
  final int amountSantim;
  final String currency;
  final String status;
  final String? createdAt;

  const Commission({
    required this.id,
    required this.driverId,
    required this.amountSantim,
    required this.currency,
    required this.status,
    this.createdAt,
  });

  factory Commission.fromJson(Map<String, dynamic> j) => Commission(
        id: j['id']?.toString() ?? '',
        driverId: j['driverId']?.toString() ?? '',
        amountSantim: (j['amountSantim'] as num?)?.toInt() ?? 0,
        currency: j['currency']?.toString() ?? 'ETB',
        status: j['status']?.toString() ?? 'CREATED',
        createdAt: j['createdAt']?.toString(),
      );
}
