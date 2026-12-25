import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/providers/auth_provider.dart';
import '../data/profile_repository.dart';
import '../models/user_model.dart';

final profileProvider = FutureProvider.autoDispose<UserModel?>((ref) async {
  ref.watch(authProvider);
  final token = await ref.read(authProvider.notifier).getValidAccessToken();

  if (token == null || token.isEmpty) {
    return null;
  }

  final repository = ref.read(profileRepositoryProvider);
  return repository.getUserProfile(token);
});
