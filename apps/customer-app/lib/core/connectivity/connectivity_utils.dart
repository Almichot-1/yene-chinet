import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'connectivity_provider.dart';

/// Last known / settled connectivity state without awaiting.
///
/// Optimistically returns `true` when the provider has not emitted yet, so a
/// pre-flight check never blocks a freshly instantiated screen just because the
/// first async emission hasn't arrived yet.
bool isOnlineSync(WidgetRef ref) =>
    ref.read(connectivityProvider).value ?? true;
