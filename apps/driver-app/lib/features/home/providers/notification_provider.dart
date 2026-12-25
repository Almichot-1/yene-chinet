import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/notification_repository.dart';
import '../models/notification_item.dart';

final unreadCountProvider = FutureProvider<int>((ref) async {
  final repository = ref.watch(notificationRepositoryProvider);
  return repository.getUnreadCount();
});

class NotificationListNotifier
    extends Notifier<AsyncValue<List<NotificationItem>>> {
  @override
  AsyncValue<List<NotificationItem>> build() {
    _load();
    return const AsyncValue.loading();
  }

  NotificationRepository get _repository => ref.read(notificationRepositoryProvider);

  Future<void> _load() async {
    try {
      final response = await _repository.getNotifications();
      state = AsyncValue.data(response.notifications);
    } catch (e, st) {
      state = AsyncValue.error(e, st);
    }
  }

  Future<void> refresh() => _load();

  Future<void> markAsRead(String notificationId) async {
    state.whenData((notifications) {
      state = AsyncValue.data(
        notifications.map((n) {
          if (n.id == notificationId) return n.copyWith(isRead: true);
          return n;
        }).toList(),
      );
    });

    try {
      await _repository.markAsRead(notificationId);
      ref.invalidate(unreadCountProvider);
    } catch (e) {
      if (kDebugMode) debugPrint('markAsRead API failed: $e');
      try { await _load(); } catch (_) {}
      ref.invalidate(unreadCountProvider);
    }
  }

  Future<void> markAllAsRead() async {
    state.whenData((notifications) {
      state = AsyncValue.data(
        notifications.map((n) => n.copyWith(isRead: true)).toList(),
      );
    });

    try {
      await _repository.markAllAsRead();
      ref.invalidate(unreadCountProvider);
    } catch (e) {
      if (kDebugMode) debugPrint('markAllAsRead API failed: $e');
      try { await _load(); } catch (_) {}
      ref.invalidate(unreadCountProvider);
    }
  }

  Future<void> deleteNotification(String notificationId) async {
    state.whenData((notifications) {
      state = AsyncValue.data(
        notifications.where((n) => n.id != notificationId).toList(),
      );
    });

    try {
      await _repository.deleteNotification(notificationId);
      ref.invalidate(unreadCountProvider);
    } catch (e) {
      if (kDebugMode) debugPrint('deleteNotification API failed: $e');
      try { await _load(); } catch (_) {}
      ref.invalidate(unreadCountProvider);
    }
  }

  Future<void> deleteNotifications(List<String> ids) async {
    state.whenData((notifications) {
      state = AsyncValue.data(
        notifications.where((n) => !ids.contains(n.id)).toList(),
      );
    });

    try {
      await _repository.deleteNotifications(ids);
      try { await _load(); } catch (_) {}
      ref.invalidate(unreadCountProvider);
    } catch (e) {
      if (kDebugMode) debugPrint('deleteNotifications API failed: $e');
      try { await _load(); } catch (_) {}
      ref.invalidate(unreadCountProvider);
    }
  }
}

final notificationListProvider =
    NotifierProvider.autoDispose<NotificationListNotifier, AsyncValue<List<NotificationItem>>>(
  NotificationListNotifier.new,
);
