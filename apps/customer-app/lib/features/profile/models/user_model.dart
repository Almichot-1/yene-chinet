class UserAddress {
  final String? id;
  final String? label;
  final String? addressLine1;
  final String? addressLine2;
  final String? city;
  final String? region;
  final String? country;
  final String? postalCode;
  final double? latitude;
  final double? longitude;

  UserAddress({
    this.id,
    this.label,
    this.addressLine1,
    this.addressLine2,
    this.city,
    this.region,
    this.country,
    this.postalCode,
    this.latitude,
    this.longitude,
  });

  factory UserAddress.fromJson(Map<String, dynamic> json) {
    return UserAddress(
      id: json['id'],
      label: json['label'],
      addressLine1: json['addressLine1'],
      addressLine2: json['addressLine2'],
      city: json['city'],
      region: json['region'],
      country: json['country'],
      postalCode: json['postalCode'],
      latitude: json['latitude'] != null ? (json['latitude'] as num).toDouble() : null,
      longitude: json['longitude'] != null ? (json['longitude'] as num).toDouble() : null,
    );
  }
}

class UserModel {
  final String id;
  final String fullName;
  final String phone;
  final String? email;
  final String? profileImageUrl;
  final String? role;
  final String? status;
  final bool notificationsEnabled;
  final UserAddress? address;

  UserModel({
    required this.id,
    required this.fullName,
    required this.phone,
    this.email,
    this.profileImageUrl,
    this.role,
    this.status,
    this.notificationsEnabled = true,
    this.address,
  });

  factory UserModel.fromJson(Map<String, dynamic> json) {
    return UserModel(
      id: json['id'] ?? '',
      fullName: json['fullName'] ?? '',
      phone: json['phone'] ?? '',
      email: json['email'],
      profileImageUrl: json['profileImageUrl'],
      role: json['role'],
      status: json['status'],
      notificationsEnabled: json['notificationsEnabled'] ?? true,
      address: json['address'] != null ? UserAddress.fromJson(json['address']) : null,
    );
  }
}
