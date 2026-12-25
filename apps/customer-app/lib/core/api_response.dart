/// Generic wrapper for the gateway success envelope:
/// `{ "success": true, "data": T, "message": "...", "meta": { page, limit, total } }`
class ApiResponse<T> {
  final bool success;
  final T? data;
  final String? message;

  /// Pagination meta for list endpoints (design 8.1), plus extra counters
  /// some services add (e.g. `unreadCount`).
  final Map<String, dynamic>? meta;

  const ApiResponse({
    required this.success,
    this.data,
    this.message,
    this.meta,
  });

  factory ApiResponse.fromJson(
    Map<String, dynamic> json, {
    T Function(Map<String, dynamic>)? fromJsonT,
    T Function(List<dynamic>)? fromJsonListT,
  }) {
    T? parsedData;

    final rawData = json['data'];
    if (rawData != null) {
      if (fromJsonT != null && rawData is Map) {
        parsedData = fromJsonT(Map<String, dynamic>.from(rawData));
      } else if (fromJsonListT != null && rawData is List) {
        parsedData = fromJsonListT(rawData);
      } else if (rawData is T) {
        parsedData = rawData;
      } else if (rawData is Map && (T == dynamic || T == (Map<String, dynamic>))) {
        parsedData = Map<String, dynamic>.from(rawData) as T;
      }
    }

    final rawMeta = json['meta'];
    return ApiResponse<T>(
      success: json['success'] == true,
      data: parsedData,
      message: json['message']?.toString(),
      meta: rawMeta is Map ? Map<String, dynamic>.from(rawMeta) : null,
    );
  }
}

/// Paginated response wrapper.
class PaginatedResponse<T> {
  final List<T> items;
  final int total;
  final int page;
  final int limit;
  final bool hasMore;

  const PaginatedResponse({
    required this.items,
    required this.total,
    required this.page,
    required this.limit,
    required this.hasMore,
  });

  /// Parses `{ data: [...], meta: { page, limit, total } }` (design 8.1).
  factory PaginatedResponse.fromJson(
    Map<String, dynamic> json,
    T Function(Map<String, dynamic>) fromJsonT,
  ) {
    final raw = json['data'];
    final meta = json['meta'] is Map ? Map<String, dynamic>.from(json['meta'] as Map) : <String, dynamic>{};
    final list = (raw is List ? raw : const <dynamic>[])
        .whereType<Map>()
        .map((e) => fromJsonT(Map<String, dynamic>.from(e)))
        .toList();
    final total = (meta['total'] as num?)?.toInt() ?? list.length;
    final page = (meta['page'] as num?)?.toInt() ?? 1;
    final limit = (meta['limit'] as num?)?.toInt() ?? 20;

    return PaginatedResponse(
      items: list,
      total: total,
      page: page,
      limit: limit,
      hasMore: page * limit < total,
    );
  }
}
