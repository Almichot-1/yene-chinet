import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';

import '../../../core/api_client.dart';
import '../models/driver_profile.dart';
import '../../auth/providers/auth_provider.dart';

final driverRepositoryProvider = Provider<DriverRepository>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  final authNotifier = ref.watch(authProvider.notifier);
  return DriverRepository(apiClient, authNotifier, ref);
});

/// Driver profile, documents/KYC, vehicles and presence — Supply Service
/// (design 5.5) through the API Gateway.
class DriverRepository {
  final ApiClient _api;
  // ignore: unused_field
  final AuthNotifier _auth;
  final Ref _ref;

  /// Default presign endpoint for KYC / profile files (bucket yc-kyc).
  static const documentsPresignPath = '/drivers/me/documents/upload-url';

  DriverRepository(this._api, this._auth, this._ref);

  Future<DriverProfile?> getMyDriverProfile() async {
    final response = await _api.get<Map<String, dynamic>>('/drivers/me');
    final data = response.data;
    if (data == null) return null;
    // Phone/email are owned by Identity; merge them from the stored session.
    final user = _ref.read(authSessionProvider).user ?? const <String, dynamic>{};
    final merged = <String, dynamic>{
      ...data,
      'phone': data['phone'] ?? user['phone'],
      'email': data['email'] ?? user['email'],
    };
    return DriverProfile.fromJson(merged);
  }

  /// Old `PATCH /drivers/me/status` -> `POST /drivers/me/online {lat,lng}` / `offline`.
  Future<void> updateOnlineStatus(bool online) async {
    if (!online) {
      await _api.post('/drivers/me/offline');
      return;
    }
    final position = await _currentPosition();
    await _api.post('/drivers/me/online', data: {
      'lat': position?.latitude ?? 0,
      'lng': position?.longitude ?? 0,
      if (position != null) 'heading': position.heading,
      if (position != null) 'speed': position.speed,
    });
  }

  /// Heartbeat while online (every 30 s; 90 s without one means OFFLINE).
  Future<void> sendHeartbeat({
    required double lat,
    required double lng,
    double? heading,
    double? speed,
    double? accuracy,
  }) async {
    await _api.post('/drivers/me/location', data: {
      'lat': lat,
      'lng': lng,
      if (heading != null) 'heading': heading,
      if (speed != null) 'speed': speed,
      if (accuracy != null) 'accuracy': accuracy,
    });
  }

  Future<Map<String, dynamic>?> getEligibility() async {
    final response = await _api.get<Map<String, dynamic>>('/drivers/me/eligibility');
    return response.data;
  }

  /// Old `POST /drivers/register` is now three calls (design 5.5):
  /// `PATCH /drivers/me` (numbers) -> `POST /drivers/me/documents` per file ->
  /// `POST /kyc/cases` (DRIVER_IDENTITY, DRIVER_LICENSE). Returns the profile.
  ///
  /// [data] keeps the old shape: { nationalIdNumber, licenseNumber,
  /// documents: { nationalIdFrontUrl, nationalIdBackUrl, licenseFrontUrl, licenseBackUrl } }
  /// where the "Url" values are now storage keys from [uploadToImgBBFromBytes].
  Future<Map<String, dynamic>?> registerDriver(Map<String, dynamic> data) async {
    await _api.patch('/drivers/me', data: {
      if (data['nationalIdNumber'] != null) 'nationalIdNumber': data['nationalIdNumber'],
      if (data['licenseNumber'] != null) 'licenseNumber': data['licenseNumber'],
    });

    final docs = data['documents'] is Map
        ? Map<String, dynamic>.from(data['documents'] as Map)
        : const <String, dynamic>{};
    final idKeys = <String>[];
    final licenseKeys = <String>[];

    Future<void> link(String? key, String type, String side, List<String> bucket) async {
      if (key == null || key.isEmpty) return;
      await _api.post('/drivers/me/documents', data: {
        'type': type,
        'side': side,
        'fileKey': key,
      });
      bucket.add(key);
    }

    await link(docs['nationalIdFrontUrl']?.toString(), 'NATIONAL_ID', 'FRONT', idKeys);
    await link(docs['nationalIdBackUrl']?.toString(), 'NATIONAL_ID', 'BACK', idKeys);
    await link(docs['licenseFrontUrl']?.toString(), 'DRIVER_LICENSE', 'FRONT', licenseKeys);
    await link(docs['licenseBackUrl']?.toString(), 'DRIVER_LICENSE', 'BACK', licenseKeys);

    if (idKeys.isNotEmpty) {
      await _api.post('/kyc/cases', data: {'type': 'DRIVER_IDENTITY', 'fileKeys': idKeys});
    }
    if (licenseKeys.isNotEmpty) {
      await _api.post('/kyc/cases', data: {'type': 'DRIVER_LICENSE', 'fileKeys': licenseKeys});
    }

    final profile = await _api.get<Map<String, dynamic>>('/drivers/me');
    return profile.data;
  }

  /// Own KYC cases (`GET /kyc/cases/me`).
  Future<List<Map<String, dynamic>>> getMyKycCases() async {
    final response = await _api.get<dynamic>('/kyc/cases/me');
    final data = response.data;
    if (data is List) {
      return data.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }
    return const [];
  }

  /// Profile photo: presign upload, then `PATCH /drivers/me {profilePhotoKey}`.
  Future<String?> uploadProfilePicture(String filePath) async {
    final key = await _api.uploadViaPresign(
      documentsPresignPath,
      filePath: filePath,
      extra: const {'type': 'PROFILE_PHOTO'},
    );
    await setProfilePictureUrl(key);
    return key;
  }

  /// Sets the profile photo from an uploaded storage key.
  Future<void> setProfilePictureUrl(String key) async {
    await _api.patch('/drivers/me', data: {'profilePhotoKey': key});
  }

  /// Old `GET /vehicles/my` -> `GET /drivers/me/vehicles`.
  Future<List<Map<String, dynamic>>> getMyVehicles() async {
    final response = await _api.get<dynamic>('/drivers/me/vehicles');
    final data = response.data;
    if (data is! List) return [];
    return data.whereType<Map>().map((e) {
      final v = Map<String, dynamic>.from(e);
      // Screens compare lower-case statuses ('active').
      if (v['status'] is String) v['status'] = (v['status'] as String).toLowerCase();
      return v;
    }).toList();
  }

  /// Fetch public pricing catalog (vehicle categories, materials, units).
  Future<Map<String, dynamic>> getPricingCatalog() async {
    final response = await _api.get<Map<String, dynamic>>('/pricing/catalog');
    if (!response.success) {
      throw Exception(response.message ?? 'Failed to fetch pricing catalog');
    }
    return response.data ?? <String, dynamic>{};
  }

  /// Old `POST /vehicles` -> `POST /drivers/me/vehicles`. The old body is mapped;
  /// file "Url" fields now carry storage keys. Registration/insurance keys open
  /// the vehicle KYC cases on the server.
  Future<String> registerVehicle(Map<String, dynamic> vehicleData) async {
    final vehicleType = vehicleData['vehicleType']?.toString();
    final response = await _api.post<Map<String, dynamic>>(
      '/drivers/me/vehicles',
      data: {
        'plateNumber': vehicleData['plateNumber'],
        if (vehicleType != null) 'vehicleType': vehicleType,
        if (vehicleType != null) 'vehicleCategoryCode': vehicleType,
        if (vehicleData['brand'] != null) 'brand': vehicleData['brand'],
        if (vehicleData['model'] != null) 'model': vehicleData['model'],
        if (vehicleData['year'] != null) 'year': vehicleData['year'],
        'capacityKg': vehicleData['capacityKg'],
        if (vehicleData['capacityM3'] != null) 'capacityM3': vehicleData['capacityM3'],
        if (vehicleData['imageUrl'] != null) 'imageKey': vehicleData['imageUrl'],
        if (vehicleData['ownershipFileUrl'] != null)
          'ownershipFileKey': vehicleData['ownershipFileUrl'],
        if (vehicleData['registrationFileUrl'] != null)
          'registrationFileKey': vehicleData['registrationFileUrl'],
        if (vehicleData['insuranceFileUrl'] != null)
          'insuranceFileKey': vehicleData['insuranceFileUrl'],
        'makeActive': true,
      },
    );
    final data = response.data;
    if (data == null) throw Exception('No response data from vehicle creation');
    final vehicleId = (data['id'] ?? data['vehicleId'] ?? data['vehicle']?['id'])?.toString();
    if (vehicleId == null || vehicleId.isEmpty) {
      throw Exception('Vehicle created but no ID returned');
    }
    return vehicleId;
  }

  Future<void> updateVehicle(String vehicleId, Map<String, dynamic> data) async {
    await _api.patch('/drivers/me/vehicles/$vehicleId', data: data);
  }

  /// Update driver profile fields (activeVehicleId, preferredLanguage, ...).
  Future<void> updateDriver(Map<String, dynamic> data) async {
    await _api.patch('/drivers/me', data: data);
  }

  /// Uploads bytes through a pre-signed URL and returns the storage KEY
  /// (not a public URL). Name kept from the old ImgBB flow so screens change
  /// little. [presignPath] defaults to the driver documents endpoint; trip
  /// proofs pass `/trips/<id>/uploads`.
  Future<String> uploadToImgBBFromBytes({
    required String fileName,
    required List<int> bytes,
    String presignPath = documentsPresignPath,
    Map<String, dynamic>? extra,
  }) {
    return _api.uploadBytesViaPresign(presignPath, bytes: bytes, extra: extra);
  }

  /// Same for an [XFile]; returns the storage key.
  Future<String> uploadToImgBB(
    XFile file, {
    String presignPath = documentsPresignPath,
    Map<String, dynamic>? extra,
  }) async {
    final bytes = await file.readAsBytes();
    return _api.uploadBytesViaPresign(presignPath, bytes: bytes, extra: extra);
  }

  Future<Position?> _currentPosition() async {
    try {
      final permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        return null;
      }
      return await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
      ).timeout(const Duration(seconds: 8));
    } catch (_) {
      return await Geolocator.getLastKnownPosition();
    }
  }
}
