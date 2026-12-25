import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../models/notification_item.dart';

final notificationRepositoryProvider = Provider<NotificationRepository>((ref) {
  final apiClient = ref.watch(apiClientProvider);
  return NotificationRepository(apiClient);
});

/// Repository for driver notifications.
class NotificationRepository {
  final ApiClient _api;

  NotificationRepository(this._api);

  /// Fetch all notifications for the current driver.
  Future<NotificationListResponse> getNotifications({
    int page = 1,
    int limit = 20,
  }) async {
    // Notification Service inbox: `data: [...]`, `meta {page, limit, total, unreadCount}`.
    final response = await _api.get<dynamic>(
      '/notifications/me',
      queryParameters: {
        'page': page,
        'limit': limit,
      },
    );
    final meta = response.meta;
    return NotificationListResponse.fromJson({
      'notifications': response.data is List ? response.data : const <dynamic>[],
      'total': meta?.total ?? 0,
      'unreadCount': meta?.raw['unreadCount'] ?? 0,
    });
  }

  /// Mark a single notification as read.
  Future<void> markAsRead(String notificationId) async {
    await _api.post('/notifications/me/$notificationId/read');
  }

  /// Mark all notifications as read.
  Future<void> markAllAsRead() async {
    await _api.post('/notifications/me/read-all');
  }

  /// Get the current unread notification count.
  Future<int> getUnreadCount() async {
    final response = await _api.get<Map<String, dynamic>>(
      '/notifications/me/unread-count',
    );
    return (response.data?['count'] as num?)?.toInt() ?? 0;
  }

  /// Delete a notification.
  Future<void> deleteNotification(String notificationId) async {
    await _api.delete('/notifications/me/$notificationId');
  }

  /// Delete multiple notifications in one request.
  Future<void> deleteNotifications(List<String> notificationIds) async {
    await _api.post('/notifications/me/delete', data: {'ids': notificationIds});
  }
}
