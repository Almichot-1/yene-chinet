import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api_client.dart';
import '../models/notification_item.dart';

final notificationRepositoryProvider = Provider<NotificationRepository>((ref) {
  return NotificationRepository(ref.watch(apiClientProvider));
});

/// Repository for customer notifications.
class NotificationRepository {
  final ApiClient _api;

  NotificationRepository(this._api);

  /// Fetch notifications for the current customer.
  Future<NotificationListResponse> getNotifications({
    int page = 1,
    int limit = 20,
  }) async {
    // notification-service inbox: data = [...], meta = { page, limit, total, unreadCount }
    final response = await _api.get<List<NotificationItem>>(
      '/notifications/me',
      queryParameters: {
        'page': page,
        'limit': limit,
      },
      fromJsonListT: (list) => list
          .whereType<Map>()
          .map((e) => NotificationItem.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
    final items = response.data ?? const <NotificationItem>[];
    final meta = response.meta ?? const <String, dynamic>{};
    return NotificationListResponse(
      notifications: items,
      total: (meta['total'] as num?)?.toInt() ?? items.length,
      unreadCount: (meta['unreadCount'] as num?)?.toInt() ??
          items.where((n) => !n.isRead).length,
    );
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
}
