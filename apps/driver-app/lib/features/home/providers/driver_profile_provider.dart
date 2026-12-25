import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/driver_repository.dart';
import '../models/driver_profile.dart';

/// Provider for the current driver's profile (fetched from the backend).
final driverProfileProvider = FutureProvider<DriverProfile?>((ref) async {
  final repository = ref.watch(driverRepositoryProvider);
  return repository.getMyDriverProfile();
});