import 'dart:typed_data';

import '../core/api_client.dart';
import '../core/token_storage.dart';
import '../core/utils.dart';
import 'tasks/task_models.dart';

/// Calls to supply-service (agent + kyc modules) and payment-service (wallet) through the gateway.
class AgentRepository {
  final ApiClient api;
  final TokenStorage storage;

  AgentRepository(this.api, this.storage);

  // ---- profile / work status -------------------------------------------------
  Future<Map<String, dynamic>> profile() async => Map<String, dynamic>.from(await api.get('/agents/me') as Map);

  Future<void> goOnline({double? lat, double? lng}) =>
      api.post('/agents/me/online', body: {if (lat != null) 'lat': lat, if (lng != null) 'lng': lng});

  Future<void> goOffline() => api.post('/agents/me/offline');

  // ---- tasks --------------------------------------------------------------------
  Future<List<OnboardingTask>> tasks({String? status}) async {
    final data = await api.get('/agents/me/tasks', query: status == null ? null : {'status': status});
    final list = data is List ? data : (data is Map && data['items'] is List ? data['items'] as List : const []);
    return list.whereType<Map>().map((e) => OnboardingTask.fromJson(Map<String, dynamic>.from(e))).toList();
  }

  Future<OnboardingTask?> task(String id) async {
    final all = await tasks();
    for (final t in all) {
      if (t.id == id) return t;
    }
    return null;
  }

  /// Register a driver on site; Supply creates the driver account through Identity when missing.
  Future<OnboardingTask> createTask({required String driverFullName, required String driverPhone, String? notes}) async {
    final data = await api.post('/agents/me/tasks', body: {
      'driverFullName': driverFullName.trim(),
      'driverPhone': driverPhone.trim(),
      if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
    });
    return OnboardingTask.fromJson(Map<String, dynamic>.from(data as Map));
  }

  Future<void> accept(String taskId) => api.post('/agents/me/tasks/$taskId/accept');

  Future<void> recordVisit(String taskId, {required double lat, required double lng, String? notes}) =>
      api.post('/agents/me/tasks/$taskId/visit', body: {
        'lat': lat,
        'lng': lng,
        if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
        'visitedAt': DateTime.now().toUtc().toIso8601String(),
      });

  /// Pre-signed upload (storage-kit) -> PUT the file -> link it to the task driver.
  Future<void> uploadDocument(
    String taskId, {
    required String type,
    required String side,
    required Uint8List bytes,
    required String contentType,
  }) async {
    final presign = Map<String, dynamic>.from(await api.post('/agents/me/tasks/$taskId/upload-url', body: {
      'contentType': contentType,
      'sizeBytes': bytes.length,
      'type': type,
    }) as Map);
    final url = presign['uploadUrl']?.toString();
    final key = presign['key']?.toString() ?? presign['fileKey']?.toString();
    if (url == null || key == null) throw const ApiException(code: 'UPLOAD_URL_INVALID', message: 'The server did not return an upload URL.');
    final headers = <String, String>{'Content-Type': contentType};
    final h = presign['headers'];
    if (h is Map) h.forEach((k, v) => headers[k.toString()] = v.toString());
    await api.putPresigned(url, bytes, headers);
    await api.post('/agents/me/tasks/$taskId/documents', body: {'type': type, 'side': side, 'fileKey': key});
    await _rememberDoc(taskId, type);
  }

  Future<void> addVehicle(String taskId, Map<String, dynamic> vehicle) =>
      api.post('/agents/me/tasks/$taskId/vehicle', body: vehicle);

  /// Opens the KYC cases. The server answers 422 TASK_DOCUMENTS_MISSING with `details.missing` when incomplete.
  Future<Map<String, dynamic>> submit(String taskId, {String? notes}) async {
    final data = await api.post('/agents/me/tasks/$taskId/submit', body: {
      if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
    });
    return data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{};
  }

  Future<List<String>> uploadedTypes(String taskId) async => (await storage.readTaskDocs())[taskId] ?? const [];

  Future<void> _rememberDoc(String taskId, String type) async {
    final all = await storage.readTaskDocs();
    final set = {...?all[taskId], type};
    all[taskId] = set.toList();
    await storage.writeTaskDocs(all);
  }

  // ---- KYC ----------------------------------------------------------------------
  Future<List<Map<String, dynamic>>> myKycCases() async {
    final data = await api.get('/kyc/cases/me');
    final list = data is List ? data : (data is Map && data['items'] is List ? data['items'] as List : const []);
    return list.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }

  // ---- commissions / wallet ----------------------------------------------------
  Future<Paged<Commission>> commissions({int page = 1}) async {
    final p = await api.getPaged('/agents/me/commissions', page: page);
    return Paged(p.items.map(Commission.fromJson).toList(), p.page, p.limit, p.total);
  }

  /// GET /wallet/me (payment-service allows DRIVER and AGENT). Null when unavailable.
  Future<Map<String, dynamic>?> wallet() async {
    try {
      final data = await api.get('/wallet/me');
      return data is Map ? Map<String, dynamic>.from(data) : null;
    } on ApiException {
      return null;
    }
  }

  /// Commission payout request (Supply forwards to Payment and Wallet). Sends an Idempotency-Key.
  Future<Map<String, dynamic>> withdraw({
    required int amountSantim,
    required String method,
    String? accountNumber,
    String? accountHolder,
    String? bankName,
    String? phone,
    String? idempotencyKey,
  }) async {
    final data = await api.post(
      '/agents/me/withdrawals',
      body: {
        'amountSantim': amountSantim,
        'method': method,
        if (accountNumber != null && accountNumber.isNotEmpty) 'accountNumber': accountNumber,
        if (accountHolder != null && accountHolder.isNotEmpty) 'accountHolder': accountHolder,
        if (bankName != null && bankName.isNotEmpty) 'bankName': bankName,
        if (phone != null && phone.isNotEmpty) 'phone': phone,
      },
      headers: {'Idempotency-Key': idempotencyKey ?? uuidV4()},
    );
    return data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{};
  }
}
