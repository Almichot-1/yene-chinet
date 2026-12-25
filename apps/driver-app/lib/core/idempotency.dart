import 'package:uuid/uuid.dart';

const _uuid = Uuid();

/// A fresh `Idempotency-Key` header for POSTs that create money or state
/// (offer accept, withdrawals, disputes — design 8.1). Reuse the same key when
/// retrying the *same* user action so the server replays the first response.
Map<String, dynamic> idempotencyHeader([String? key]) =>
    {'Idempotency-Key': key ?? _uuid.v4()};

String newIdempotencyKey() => _uuid.v4();
