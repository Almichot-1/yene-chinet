import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/app_routes.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../models/notification_item.dart';
import '../../providers/notification_provider.dart';

class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() =>
      _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  final Set<String> _selectedIds = {};
  bool _isSelectionMode = false;

  void _toggleSelectionMode() {
    setState(() {
      _isSelectionMode = !_isSelectionMode;
      if (!_isSelectionMode) {
        _selectedIds.clear();
      }
    });
  }

  void _toggleSelection(String id) {
    setState(() {
      if (_selectedIds.contains(id)) {
        _selectedIds.remove(id);
        if (_selectedIds.isEmpty) {
          _isSelectionMode = false;
        }
      } else {
        _selectedIds.add(id);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;
    final notificationsAsync = ref.watch(notificationListProvider);

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          BrandedHeader(
            child: PageHeader(
              titleKey: 'notifications_title',
              actions: _isSelectionMode
                  ? [
                      IconButton(
                        icon: Icon(Icons.delete_outline, color: colors.danger),
                        onPressed: () async {
                          final confirm = await showDialog<bool>(
                            context: context,
                            builder: (context) => AlertDialog(
                              title: Text(context.tr('notifications_delete_confirm')),
                              actions: [
                                TextButton(
                                  onPressed: () => Navigator.pop(context, false),
                                  child: Text(context.tr('common_no')),
                                ),
                                TextButton(
                                  onPressed: () => Navigator.pop(context, true),
                                  child: Text(context.tr('common_yes')),
                                ),
                              ],
                            ),
                          );

                          if (confirm == true) {
                            if (!mounted) return;
                            final idsToDelete = _selectedIds.toList();
                            _toggleSelectionMode();
                            await ref
                                .read(notificationListProvider.notifier)
                                .deleteNotifications(idsToDelete);
                            if (mounted) {
                              ScaffoldMessenger.of(context).showSnackBar(
                                SnackBar(
                                  content: Text(context.tr('notifications_deleted')),
                                ),
                              );
                            }
                          }
                        },
                      ),
                      IconButton(
                        icon: const Icon(Icons.close, color: Colors.white),
                        onPressed: _toggleSelectionMode,
                      ),
                    ]
                  : [
                      notificationsAsync.whenOrNull(
                        data: (items) {
                          if (items.any((n) => !n.isRead)) {
                            return TextButton(
                              style: TextButton.styleFrom(foregroundColor: Colors.white),
                              onPressed: () =>
                                  ref.read(notificationListProvider.notifier).markAllAsRead(),
                              child: Text(context.tr('notifications_mark_all_read')),
                            );
                          }
                          return const SizedBox.shrink();
                        },
                      ) ?? const SizedBox.shrink(),
                    ],
            ),
          ),
          Expanded(
            child: SafeArea(
              top: false,
              child: notificationsAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(Icons.cloud_off, size: 48, color: colors.outline),
              const SizedBox(height: 12),
              Text(
                context.tr('notifications_error_loading'),
                style: TextStyle(color: colors.secondaryText),
              ),
              const SizedBox(height: 8),
              TextButton.icon(
                onPressed: () =>
                    ref.read(notificationListProvider.notifier).refresh(),
                icon: const Icon(Icons.refresh, size: 18),
                label: Text(context.tr('common_retry')),
              ),
            ],
          ),
        ),
        data: (notifications) => notifications.isEmpty
            ? Center(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(Icons.notifications_off_outlined,
                        size: 64, color: colors.outline),
                    const SizedBox(height: 16),
                    Text(
                      context.tr('notifications_empty'),
                      style: TextStyle(
                        color: colors.secondaryText,
                        fontWeight: FontWeight.w600,
                        fontSize: 16,
                      ),
                    ),
                  ],
                ),
              )
            : RefreshIndicator(
                onRefresh: () =>
                    ref.read(notificationListProvider.notifier).refresh(),
                child: ListView.builder(
                  padding: const EdgeInsets.all(20),
                  itemCount: notifications.length,
                  itemBuilder: (context, index) {
                    final n = notifications[index];
                    return _NotificationTile(
                      key: ValueKey(n.id),
                      icon: _iconForType(n.type),
                      title: n.title,
                      subtitle: n.body,
                      time: n.timeAgo,
                      isUnread: !n.isRead,
                      isSelected: _selectedIds.contains(n.id),
                      isSelectionMode: _isSelectionMode,
                      onTap: () {
                        if (_isSelectionMode) {
                          _toggleSelection(n.id);
                        } else {
                          _onNotificationTap(context, ref, n);
                        }
                      },
                      onLongPress: () {
                        if (!_isSelectionMode) {
                          setState(() {
                            _isSelectionMode = true;
                            _selectedIds.add(n.id);
                          });
                        }
                      },
                    );
                  },
                ),
              ),
      ),
              ),
            ),
          ],
        ),
    );
  }

  Future<void> _onNotificationTap(
    BuildContext context,
    WidgetRef ref,
    NotificationItem notification,
  ) async {
    ref.read(notificationListProvider.notifier).markAsRead(notification.id)
        .catchError((e) {
          if (kDebugMode) debugPrint('markAsRead error: $e');
        });

    void showNotificationPopup() {
      showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          title: Row(
            children: [
              Icon(Icons.info_outline, color: context.appColors.primaryAction),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  notification.title,
                  style: const TextStyle(fontSize: 16),
                ),
              ),
            ],
          ),
          content: Text(notification.body),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: Text(context.tr('common_got_it')),
            ),
          ],
        ),
      );
    }

    if (notification.offerId != null) {
      Navigator.pushNamed(
        context,
        AppRoutes.jobRequest,
        arguments: {'offerId': notification.offerId},
      );
      return;
    }

    showNotificationPopup();
  }

  IconData _iconForType(String type) {
    switch (type) {
      case 'job_offer':
      case 'offer_update':
      case 'offer_expired':
        return Icons.local_shipping_outlined;
      case 'status_update':
      case 'trip_update':
        return Icons.update_outlined;
      case 'payment':
        return Icons.wallet_outlined;
      case 'system':
        return Icons.info_outline;
      case 'verification':
        return Icons.verified_user_outlined;
      default:
        return Icons.notifications_outlined;
    }
  }
}

class _NotificationTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final String time;
  final bool isUnread;
  final bool isSelected;
  final bool isSelectionMode;
  final void Function()? onTap;
  final void Function()? onLongPress;

  const _NotificationTile({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.time,
    this.isUnread = false,
    this.isSelected = false,
    this.isSelectionMode = false,
    this.onTap,
    this.onLongPress,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return GestureDetector(
      onTap: onTap,
      onLongPress: onLongPress,
      child: Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: isSelected
              ? colors.accent.withValues(alpha: 0.1)
              : isUnread
              ? colors.selectedSurface
              : colors.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: isSelected
                ? colors.accent
                : isUnread
                ? colors.accent.withValues(alpha: 0.3)
                : colors.outline,
          ),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (isSelectionMode)
              Padding(
                padding: const EdgeInsets.only(right: 12.0),
                child: Checkbox(
                  value: isSelected,
                  onChanged: (_) => onTap?.call(),
                ),
              ),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: isUnread
                    ? colors.accent.withValues(alpha: 0.1)
                    : colors.selectedSurface,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: colors.accent, size: 20),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: colors.primaryText,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    subtitle,
                    style: TextStyle(
                      fontSize: 12,
                      color: colors.secondaryText,
                      height: 1.4,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 8),
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Text(
                  time,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: colors.secondaryText,
                  ),
                ),
                if (isUnread) ...[
                  const SizedBox(height: 6),
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: colors.accent,
                      shape: BoxShape.circle,
                    ),
                  ),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }
}
