import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'connectivity_provider.dart';

/// Last known / settled connectivity state without awaiting.
///
/// Optimistically returns `true` when the provider has not emitted yet, so a
/// pre-flight check never blocks a freshly instantiated screen just because the
/// first async emission hasn't arrived yet.
bool isOnlineSync(WidgetRef ref) =>
    ref.read(connectivityProvider).value ?? true;

/// Perform a real-time one-shot connectivity probe.
///
/// Unlike [isOnlineSync] (which reads the last emitted value and may be stale
/// on the very first emission), this awaits the current interface state and is
/// the safer gate for a confirm/upload/status transition that must not fire
/// while offline.
Future<bool> isOnlineNow(WidgetRef ref) async {
  try {
    final results = await Connectivity().checkConnectivity();
    return results.any((r) => r != ConnectivityResult.none);
  } catch (_) {
    // Never fail a flow because the OS refused the probe; fall back to the
    // last known settled value.
    return isOnlineSync(ref);
  }
}