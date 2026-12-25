class DriverDocument {
  final String type;
  final String side;
  final String fileUrl;
  final String status;
  final String? rejectionReason;

  const DriverDocument({
    required this.type,
    required this.side,
    required this.fileUrl,
    required this.status,
    this.rejectionReason,
  });

  /// Supply returns upper-case document types (NATIONAL_ID, DRIVER_LICENSE,
  /// VEHICLE_INSURANCE ...). The screens use the old lower-case keys.
  static String legacyType(String raw) {
    switch (raw.toUpperCase()) {
      case 'NATIONAL_ID':
        return 'national_id';
      case 'DRIVER_LICENSE':
        return 'driver_license';
      case 'VEHICLE_REGISTRATION':
        return 'vehicle_registration';
      case 'VEHICLE_INSURANCE':
        return 'insurance';
      case 'VEHICLE_OWNERSHIP':
        return 'ownership';
      case 'VEHICLE_INSPECTION':
        return 'inspection';
      default:
        return raw.toLowerCase();
    }
  }

  factory DriverDocument.fromJson(Map<String, dynamic> json) {
    return DriverDocument(
      type: legacyType(json['type']?.toString() ?? ''),
      side: (json['side']?.toString() ?? '').toLowerCase(),
      fileUrl: json['fileUrl']?.toString() ?? '',
      status: json['status']?.toString() ?? '',
      rejectionReason: json['rejectionReason']?.toString(),
    );
  }

  bool get isApproved => status.toLowerCase() == 'approved';
  bool get isRejected => status.toLowerCase() == 'rejected';
  bool get isExpired => status.toLowerCase() == 'expired';
}

class DriverProfile {
  final String userId;
  final String fullName;
  final String phone;
  final String? email;
  final String? profileImageUrl;
  final String role;
  final String? organizationId;
  final String nationalIdNumber;
  final String licenseNumber;
  final String approvalStatus;
  final bool onlineStatus;
  final String? activeVehicleId;
  final double ratingAvg;
  final int ratingCount;
  final int completedTrips;
  final List<DriverDocument> documents;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const DriverProfile({
    required this.userId,
    required this.fullName,
    required this.phone,
    required this.email,
    this.profileImageUrl,
    required this.role,
    required this.organizationId,
    required this.nationalIdNumber,
    required this.licenseNumber,
    required this.approvalStatus,
    required this.onlineStatus,
    required this.activeVehicleId,
    required this.ratingAvg,
    required this.ratingCount,
    this.completedTrips = 0,
    required this.documents,
    required this.createdAt,
    required this.updatedAt,
  });

  factory DriverProfile.fromJson(Map<String, dynamic> json) {
    final documents = <DriverDocument>[];
    final rawDocuments = json['documents'];
    if (rawDocuments is List) {
      for (final item in rawDocuments) {
        if (item is Map<String, dynamic>) {
          documents.add(DriverDocument.fromJson(item));
        } else if (item is Map) {
          documents.add(
            DriverDocument.fromJson(Map<String, dynamic>.from(item)),
          );
        }
      }
    }

    return DriverProfile(
      userId: (json['userId'] ?? json['driverId'])?.toString() ?? '',
      fullName: json['fullName']?.toString() ?? 'Unknown Driver',
      phone: json['phone']?.toString() ?? '',
      email: json['email']?.toString(),
      profileImageUrl: (json['profileImageUrl'] ?? json['profilePhotoUrl'])?.toString(),
      role: json['role']?.toString() ?? 'DRIVER',
      organizationId: (json['organizationId'] ?? json['orgId'])?.toString(),
      nationalIdNumber: json['nationalIdNumber']?.toString() ?? '',
      licenseNumber: json['licenseNumber']?.toString() ?? '',
      approvalStatus: json['approvalStatus']?.toString() ?? 'pending',
      onlineStatus: json['onlineStatus'] == true || json['online'] == true,
      activeVehicleId: json['activeVehicleId']?.toString(),
      ratingAvg: (json['ratingAvg'] as num?)?.toDouble() ?? 0,
      ratingCount: (json['ratingCount'] as num?)?.toInt() ?? 0,
      completedTrips: (json['completedTrips'] as num?)?.toInt() ?? 0,
      documents: documents,
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? ''),
      updatedAt: DateTime.tryParse(json['updatedAt']?.toString() ?? ''),
    );
  }

  String get ratingLabel {
    if (ratingCount <= 0) {
      return '—';
    }

    final rounded = ratingAvg.toStringAsFixed(
      ratingAvg == ratingAvg.roundToDouble() ? 0 : 1,
    );
    return '$rounded ($ratingCount)';
  }

  String get onlineLabel => onlineStatus ? 'Online' : 'Offline';

  bool get isVerified => approvalStatus.toLowerCase() == 'verified';

  bool get isRejected => approvalStatus.toLowerCase() == 'rejected';

  bool get isPendingReview => approvalStatus.toLowerCase() == 'pending';

  String documentStatusFor(String type) {
    final docs = documents.where((doc) => doc.type == type).toList();
    if (docs.isEmpty) {
      return 'unverified';
    }

    if (docs.any((doc) => doc.isRejected)) {
      return 'rejected';
    }

    if (docs.any((doc) => doc.isExpired)) {
      return 'expired';
    }

    final allApproved = docs.every((doc) => doc.isApproved);
    if (allApproved) {
      return 'verified';
    }

    return 'pending';
  }

  String? rejectionReasonFor(String type) {
    for (final doc in documents) {
      if (doc.type == type && doc.rejectionReason != null &&
          doc.rejectionReason!.isNotEmpty) {
        return doc.rejectionReason;
      }
    }
    return null;
  }
}
