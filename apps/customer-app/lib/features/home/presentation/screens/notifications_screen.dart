import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/skeleton_list.dart';
import '../../../auth/providers/auth_provider.dart';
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
    final authState = ref.watch(authProvider);
    final notificationsAsync = ref.watch(notificationListProvider);

    if (!authState.isAuthenticated) {
      return Scaffold(
        backgroundColor: colors.pageBackground,
        appBar: AppBar(
          leading: IconButton(
            onPressed: () => Navigator.maybePop(context),
            tooltip: MaterialLocalizations.of(context).backButtonTooltip,
            icon: Icon(Icons.arrow_back, color: colors.accent),
          ),
          title: Text(
            context.tr('nav.notifications'),
            style: const TextStyle(
              color: Colors.white,
              fontSize: 18,
              fontWeight: FontWeight.w700,
            ),
          ),
          centerTitle: true,
        ),
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 32),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Container(
                    width: 80,
                    height: 80,
                    decoration: BoxDecoration(
                      color: colors.accent.withValues(alpha: 0.1),
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.notifications_none,
                      color: colors.accent,
                      size: 40,
                    ),
                  ),
                  const SizedBox(height: 24),
                  Text(
                    context.tr('notifications.guest.title'),
                    style: TextStyle(
                      color: colors.primaryText,
                      fontSize: 20,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    context.tr('notifications.guest.subtitle'),
                    textAlign: TextAlign.center,
                    style: TextStyle(color: colors.secondaryText, fontSize: 14),
                  ),
                  const SizedBox(height: 32),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      onPressed: () => Navigator.pushNamed(context, '/login'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: colors.primaryAction,
                        foregroundColor: Colors.white,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(18),
                        ),
                        padding: const EdgeInsets.symmetric(vertical: 18),
                      ),
                      child: Text(
                        context.tr('common.signIn'),
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: colors.pageBackground,
      appBar: AppBar(
        leading: IconButton(
          onPressed: () => Navigator.maybePop(context),
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          icon: Icon(Icons.arrow_back, color: colors.accent),
        ),
        title: Text(
          context.tr('nav.notifications'),
          style: const TextStyle(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        centerTitle: true,
        actions: [
          if (_isSelectionMode) ...[
            IconButton(
              icon: Icon(Icons.delete_outline, color: colors.danger),
              onPressed: () async {
                final confirm = await showDialog<bool>(
                  context: context,
                  builder: (context) => AlertDialog(
                    title: Text(context.tr('notifications.deleteConfirm')),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.pop(context, false),
                        child: Text(context.tr('common.no')),
                      ),
                      TextButton(
                        onPressed: () => Navigator.pop(context, true),
                        child: Text(context.tr('common.yes')),
                      ),
                    ],
                  ),
                );

                if (confirm == true) {
                  final idsToDelete = _selectedIds.toList();
                  _toggleSelectionMode();
                  await ref
                      .read(notificationListProvider.notifier)
                      .deleteNotifications(idsToDelete);
                }
              },
            ),
            IconButton(
              icon: Icon(Icons.close, color: Colors.white),
              onPressed: _toggleSelectionMode,
            ),
          ] else ...[
            notificationsAsync.whenOrNull(
                  data: (items) {
                    if (items.any((n) => !n.isRead)) {
                      return TextButton(
                        style: TextButton.styleFrom(
                          foregroundColor: Colors.white,
                        ),
                        onPressed: () async {
                          await ref
                              .read(notificationListProvider.notifier)
                              .markAllAsRead();
                          ref.invalidate(unreadCountProvider);
                        },
                        child: Text(context.tr('notifications.markAllRead')),
                      );
                    }
                    return const SizedBox.shrink();
                  },
                ) ??
                const SizedBox.shrink(),
          ],
        ],
      ),
      body: SafeArea(
        child: notificationsAsync.when(
          loading: () => const SkeletonList(),
          error: (e, _) => Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(Icons.cloud_off, size: 48, color: colors.outline),
                const SizedBox(height: 12),
                Text(
                  context.tr('notifications.error'),
                  style: TextStyle(color: colors.secondaryText),
                ),
                const SizedBox(height: 8),
                TextButton.icon(
                  onPressed: () =>
                      ref.read(notificationListProvider.notifier).refresh(),
                  icon: const Icon(Icons.refresh, size: 18),
                  label: Text(context.tr('general.retry')),
                ),
              ],
            ),
          ),
          data: (notifications) => notifications.isEmpty
              ? Center(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Icon(
                        Icons.notifications_off_outlined,
                        size: 64,
                        color: colors.outline,
                      ),
                      const SizedBox(height: 16),
                      Text(
                        context.tr('notifications.empty'),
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
                        key: ValueKey('${n.id}_${n.isRead}'),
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
    );
  }

  Future<void> _onNotificationTap(
    BuildContext context,
    WidgetRef ref,
    NotificationItem notification,
  ) async {
    await ref
        .read(notificationListProvider.notifier)
        .markAsRead(notification.id)
        .catchError((e) {
          if (kDebugMode) debugPrint('markAsRead error: $e');
        });
    ref.invalidate(unreadCountProvider);

    void showNotificationPopup() {
      showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
          ),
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
              child: Text(context.tr('common.ok')),
            ),
          ],
        ),
      );
    }

    if (notification.offerId != null) {
      if (context.mounted) Navigator.pushNamed(context, '/home');
      return;
    }

    if (context.mounted) {
      showNotificationPopup();
    }
  }

  IconData _iconForType(String type) {
    switch (type) {
      case 'status_update':
      case 'trip_update':
        return Icons.update_outlined;
      case 'payment':
        return Icons.wallet_outlined;
      case 'system':
        return Icons.info_outline;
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
