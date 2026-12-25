import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Emits `true` while the device has at least one active network interface,
/// `false` when all networks are unreachable.
///
/// `connectivity_plus` reports the transport type, not real internet egress; a
/// `ConnectivityResult.none` reliably indicates "offline", which is what the
/// offline banner and pre-flight checks key off of.
final connectivityProvider = StreamProvider<bool>((ref) {
  return Connectivity()
      .onConnectivityChanged
      .map((results) => results.any((r) => r != ConnectivityResult.none));
});