import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../../../core/api_exceptions.dart';
import '../../../core/image_media_type.dart';
import '../../../core/network_error_mapper.dart';
import '../models/user_model.dart';
import '../../auth/providers/auth_provider.dart';

final profileRepositoryProvider = Provider<ProfileRepository>((ref) {
  return ProfileRepository(
    ref.watch(apiClientProvider),
    ref.watch(authProvider.notifier),
  );
});

class ProfileRepository {
  final ApiClient _api;
  final AuthNotifier _auth;

  ProfileRepository(this._api, this._auth);

  /// Account (identity `GET /users/me`) + customer profile
  /// (`GET /customers/me`) + signed photo URL, merged into the old user shape.
  Future<Map<String, dynamic>> _loadMergedProfile() async {
    final account = await _api.get<Map<String, dynamic>>('/users/me');
    final merged = <String, dynamic>{...?account.data};
    // Old UI checks status == 'verified'; identity's ACTIVE means the same.
    if (merged['status'] == 'ACTIVE') merged['status'] = 'verified';
    try {
      final customer = await _api.get<Map<String, dynamic>>('/customers/me');
      final c = customer.data ?? <String, dynamic>{};
      merged['notificationsEnabled'] = c['notificationsEnabled'] ?? true;
      merged['address'] = c['address'];
      merged['preferredLanguage'] = c['preferredLanguage'];
      merged['companyName'] = c['companyName'];
      if ((c['email'] ?? '').toString().isNotEmpty) merged['email'] = c['email'];
      if (c['photoKey'] != null) {
        merged['profileImageUrl'] = await _photoUrl();
      }
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'loadCustomerProfile');
    }
    return merged;
  }

  Future<String?> _photoUrl() async {
    try {
      final res = await _api.get<Map<String, dynamic>>('/customers/me/photo');
      return res.data?['photoUrl']?.toString();
    } catch (_) {
      return null;
    }
  }

  Future<UserModel?> getUserProfile(String accessToken) async {
    try {
      return UserModel.fromJson(await _loadMergedProfile());
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'getUserProfile');
      return null;
    }
  }

  /// Update profile and/or address via PATCH /customers/me (the old
  /// `{ profile, address }` body is accepted by customer-service).
  Future<({bool success, String? message, UserModel? user})> updateProfile({
    required String accessToken,
    Map<String, dynamic>? profile,
    Map<String, dynamic>? address,
  }) async {
    try {
      final payload = <String, dynamic>{};
      if (profile != null) payload['profile'] = profile;
      if (address != null) payload['address'] = address;

      final response = await _api.patch<Map<String, dynamic>>(
        '/customers/me',
        data: payload,
      );

      return (
        success: response.success,
        message: response.message,
        user: response.success ? UserModel.fromJson(await _loadMergedProfile()) : null,
      );
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'updateProfile');
      return (
        success: false,
        message: _friendlyMessage(e),
        user: null,
      );
    }
  }

  /// Update notification preference via PATCH /customers/me
  Future<({bool success, String? message, UserModel? user})> updateNotificationsEnabled({
    required String accessToken,
    required bool enabled,
  }) async {
    try {
      final response = await _api.patch<Map<String, dynamic>>(
        '/customers/me',
        data: {'notificationsEnabled': enabled},
      );

      return (
        success: response.success,
        message: response.message,
        user: response.success ? UserModel.fromJson(await _loadMergedProfile()) : null,
      );
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'updateNotificationsEnabled');
      return (
        success: false,
        message: _friendlyMessage(e),
        user: null,
      );
    }
  }

  /// Uploads the photo with a pre-signed URL (customer-service
  /// `POST /customers/me/photo/upload-url`, storage-kit) and returns the
  /// storage key. Name kept for the existing call sites; ImgBB is no longer used.
  Future<String?> uploadToImgBB(Uint8List imageBytes) async {
    try {
      final token = await _auth.getValidAccessToken();
      if (token == null || token.isEmpty) {
        throw Exception('Not authenticated');
      }
      final contentType = imageMediaTypeForBytes(imageBytes).mimeType;
      final presign = await _api.post<Map<String, dynamic>>(
        '/customers/me/photo/upload-url',
        data: {'contentType': contentType, 'sizeBytes': imageBytes.length},
      );
      final data = presign.data ?? <String, dynamic>{};
      final uploadUrl = data['uploadUrl']?.toString();
      final key = data['key']?.toString() ?? data['fileId']?.toString();
      if (uploadUrl == null || key == null) return null;

      // Plain Dio (no auth interceptors): the pre-signed URL carries its own auth.
      final dio = Dio();
      final headers = <String, dynamic>{'Content-Type': contentType};
      final extra = data['headers'];
      if (extra is Map) extra.forEach((k, v) => headers[k.toString()] = v.toString());
      await dio.put<void>(
        uploadUrl,
        data: Stream.fromIterable([imageBytes]),
        options: Options(headers: {...headers, Headers.contentLengthHeader: imageBytes.length}),
      );
      return key;
    } catch (e) {
      if (kDebugMode) debugPrint('Profile photo upload exception: $e');
      return null;
    }
  }

  /// Sets the uploaded photo (`PATCH /customers/me/photo {fileKey}`).
  /// [profileImageUrl] is the storage key returned by [uploadToImgBB].
  Future<({bool success, String? message, String? imageUrl})>
  updateProfilePicture({
    required String accessToken,
    required String profileImageUrl,
  }) async {
    try {
      final response = await _api.patch<Map<String, dynamic>>(
        '/customers/me/photo',
        data: {'fileKey': profileImageUrl},
      );
      final url = response.success ? await _photoUrl() : null;
      return (
        success: response.success,
        message: response.message,
        imageUrl: url,
      );
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'updateProfilePicture');
      return (
        success: false,
        message: _friendlyMessage(e),
        imageUrl: null,
      );
    }
  }

  /// Delete profile picture (`DELETE /customers/me/photo`).
  Future<({bool success, String? message})> deleteProfilePicture({
    required String accessToken,
  }) async {
    try {
      final response = await _api.delete<Map<String, dynamic>>(
        '/customers/me/photo',
      );
      return (success: response.success, message: response.message);
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'deleteProfilePicture');
      return (success: false, message: _friendlyMessage(e));
    }
  }

  /// Returns a friendly error key for transport errors, otherwise the
  /// server-provided message for API errors.
  String? _friendlyMessage(Object error) {
    final key = NetworkErrorMapper.keyIfNetwork(error);
    if (key != null) return key;
    if (error is ApiException) return error.message;
    return null;
  }
}