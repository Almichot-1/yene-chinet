/// Generic wrapper for the gateway's JSON envelope:
/// `{ "success": true, "data": T, "message": "...", "meta": { page, limit, total } }`
/// Lists come back as `data: [...]` with `meta`. Errors use
/// `{ "error": { "code", "message", "details", "requestId" } }` and are mapped
/// to [ApiException]s by the ApiClient.
class ApiResponse<T> {
  final bool success;
  final T? data;
  final String? message;

  /// Pagination metadata for list endpoints (`meta { page, limit, total }`).
  final PageMeta? meta;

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
      meta: rawMeta is Map ? PageMeta.fromJson(Map<String, dynamic>.from(rawMeta)) : null,
    );
  }
}

/// `meta { page, limit, total }` from list endpoints (design 8.1).
class PageMeta {
  final int page;
  final int limit;
  final int total;
  final Map<String, dynamic> raw;

  const PageMeta({
    required this.page,
    required this.limit,
    required this.total,
    this.raw = const {},
  });

  bool get hasMore => page * limit < total;

  factory PageMeta.fromJson(Map<String, dynamic> json) => PageMeta(
        page: (json['page'] as num?)?.toInt() ?? 1,
        limit: (json['limit'] as num?)?.toInt() ?? 20,
        total: (json['total'] as num?)?.toInt() ?? 0,
        raw: json,
      );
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

  factory PaginatedResponse.fromJson(
    Map<String, dynamic> json,
    T Function(Map<String, dynamic>) fromJsonT,
  ) {
    final rawData = json['data'];
    final meta = json['meta'] is Map
        ? PageMeta.fromJson(Map<String, dynamic>.from(json['meta'] as Map))
        : null;
    final rawList = rawData is List
        ? rawData
        : (rawData is Map ? (rawData['items'] as List<dynamic>? ?? const []) : const []);
    final list = rawList
        .whereType<Map>()
        .map((e) => fromJsonT(Map<String, dynamic>.from(e)))
        .toList();

    return PaginatedResponse(
      items: list,
      total: meta?.total ?? list.length,
      page: meta?.page ?? 1,
      limit: meta?.limit ?? list.length,
      hasMore: meta?.hasMore ?? false,
    );
  }
}
