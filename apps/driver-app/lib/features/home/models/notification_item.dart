class NotificationItem {
  final String id;
  final String title;
  final String body;
  final String type;
  final bool isRead;
  final String? shipmentId;
  final String? tripId;
  final String? offerId;
  final Map<String, dynamic>? metadata;
  final DateTime createdAt;

  const NotificationItem({
    required this.id,
    required this.title,
    required this.body,
    required this.type,
    required this.isRead,
    this.shipmentId,
    this.tripId,
    this.offerId,
    this.metadata,
    required this.createdAt,
  });

  factory NotificationItem.fromJson(Map<String, dynamic> json) {
    return NotificationItem(
      id: json['id']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      body: json['body']?.toString() ?? json['message']?.toString() ?? '',
      type: json['type']?.toString() ?? 'system',
      isRead: json['isRead'] == true || json['read'] == true,
      shipmentId: json['shipmentId']?.toString(),
      tripId: json['tripId']?.toString(),
      offerId: json['offerId']?.toString(),
      metadata: json['metadata'] is Map<String, dynamic>
          ? json['metadata'] as Map<String, dynamic>
          : null,
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? '') ?? DateTime.fromMillisecondsSinceEpoch(0),
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'title': title,
    'body': body,
    'type': type,
    'isRead': isRead,
    'shipmentId': shipmentId,
    'tripId': tripId,
    'offerId': offerId,
    'metadata': metadata,
    'createdAt': createdAt.toIso8601String(),
  };

  String get timeAgo {
    final now = DateTime.now().toUtc();
    final diff = now.difference(createdAt);

    if (diff.inSeconds < 60) return 'Just now';
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    if (diff.inDays < 7) return '${diff.inDays}d ago';
    return '${createdAt.day}/${createdAt.month}/${createdAt.year}';
  }

  NotificationItem copyWith({
    String? id,
    String? title,
    String? body,
    String? type,
    bool? isRead,
    String? shipmentId,
    String? tripId,
    String? offerId,
    Map<String, dynamic>? metadata,
    DateTime? createdAt,
  }) {
    return NotificationItem(
      id: id ?? this.id,
      title: title ?? this.title,
      body: body ?? this.body,
      type: type ?? this.type,
      isRead: isRead ?? this.isRead,
      shipmentId: shipmentId ?? this.shipmentId,
      tripId: tripId ?? this.tripId,
      offerId: offerId ?? this.offerId,
      metadata: metadata ?? this.metadata,
      createdAt: createdAt ?? this.createdAt,
    );
  }
}

class NotificationListResponse {
  final List<NotificationItem> notifications;
  final int total;
  final int unreadCount;

  const NotificationListResponse({
    required this.notifications,
    required this.total,
    required this.unreadCount,
  });

  factory NotificationListResponse.fromJson(Map<String, dynamic> json) {
    final data = json['data'] as Map<String, dynamic>? ?? json;
    final items = (data['notifications'] as List<dynamic>?)
            ?.map((e) => NotificationItem.fromJson(e as Map<String, dynamic>))
            .toList() ??
        [];

    return NotificationListResponse(
      notifications: items,
      total: (data['total'] as num?)?.toInt() ?? items.length,
      unreadCount: (data['unreadCount'] as num?)?.toInt() ?? 0,
    );
  }
}
