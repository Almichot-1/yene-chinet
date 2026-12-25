import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../../../core/localization/app_localizations.dart';
import '../../../../core/safe_tr.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/theme/brand_colors.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../profile/data/profile_repository.dart';
import '../../../profile/providers/profile_provider.dart';
import '../../../../core/widgets/page_header.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  bool _isUploadingPicture = false;

  Future<void> _pickAndUploadProfilePicture() async {
    if (_isUploadingPicture) return;
    setState(() => _isUploadingPicture = true);

    final token = await ref.read(authProvider.notifier).getValidAccessToken();
    if (token == null || token.isEmpty) {
      if (!mounted) return;
      setState(() => _isUploadingPicture = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('error.notAuthenticated'))),
      );
      return;
    }

    if (!mounted) return;
    final uploadFailedMessage = context.tr('error.imageUploadFailed');
    final picker = ImagePicker();
    final image = await picker.pickImage(
      source: ImageSource.gallery,
      imageQuality: 85,
    );
    if (image == null) {
      if (mounted) setState(() => _isUploadingPicture = false);
      return;
    }

    try {
      final Uint8List imageBytes = await image.readAsBytes();
      final repository = ref.read(profileRepositoryProvider);
      final imageUrl = await repository.uploadToImgBB(imageBytes);

      if (imageUrl == null) {
        throw Exception(uploadFailedMessage);
      }

      final result = await repository.updateProfilePicture(
        accessToken: token,
        profileImageUrl: imageUrl,
      );

      if (!mounted) return;

      if (result.success) {
        ref.invalidate(profileProvider);
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              result.message != null
                  ? safeTr(context, result.message)
                  : context.tr('profile.picture.updated'),
            ),
            backgroundColor: const Color(0xFF0F8A71),
          ),
        );
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              result.message != null
                  ? safeTr(context, result.message)
                  : context.tr('profile.picture.updateFailed'),
            ),
          ),
        );
      }
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('profile.picture.updateFailed'))),
      );
    } finally {
      if (mounted) {
        setState(() => _isUploadingPicture = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authProvider);
    final profileState = ref.watch(profileProvider);
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: SafeArea(
        top: false,
        child: Column(
          children: [
            ColoredBox(
              color: BrandColors.darkBlue,
              child: SafeArea(
                bottom: false,
                child: const PageHeader(
                  titleKey: 'nav.profile',
                  showBack: false,
                ),
              ),
            ),
            Expanded(
              child: !authState.isAuthenticated
                  ? _buildGuestView(context, appColors)
                  : profileState.when(
                      loading: () => Center(
                        child: CircularProgressIndicator(
                          color: appColors.primaryAction,
                        ),
                      ),
                      error: (err, stack) => Center(
                        child: Text(context.tr('profile.errorLoading')),
                      ),
                      data: (user) {
                        if (user == null) {
                          return Center(
                            child: Text(context.tr('profile.dataNotAvailable')),
                          );
                        }

                        return SingleChildScrollView(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 24,
                            vertical: 12,
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              const SizedBox(height: 14),
                              Center(
                                child: Stack(
                                  clipBehavior: Clip.none,
                                  children: [
                                    Container(
                                      width: 124,
                                      height: 124,
                                      decoration: BoxDecoration(
                                        color: appColors.surfaceVariant,
                                        shape: BoxShape.circle,
                                        border: Border.all(
                                          color: Theme.of(
                                            context,
                                          ).scaffoldBackgroundColor,
                                          width: 6,
                                        ),
                                        boxShadow: [
                                          BoxShadow(
                                            color: Colors.black.withValues(
                                              alpha: 0.05,
                                            ),
                                            blurRadius: 18,
                                            offset: const Offset(0, 10),
                                          ),
                                        ],
                                      ),
                                      child: ClipOval(
                                        child:
                                            user.profileImageUrl != null &&
                                                user.profileImageUrl!.isNotEmpty
                                            ? GestureDetector(
                                                onTap: () {
                                                  showDialog(
                                                    context: context,
                                                    builder: (_) => Dialog(
                                                      backgroundColor:
                                                          Colors.transparent,
                                                      child: ClipRRect(
                                                        borderRadius:
                                                            BorderRadius.circular(
                                                              12,
                                                            ),
                                                        child: CachedNetworkImage(
                                                          imageUrl: user
                                                              .profileImageUrl!,
                                                          fit: BoxFit.contain,
                                                          errorWidget: (c, u, e) =>
                                                              const SizedBox(),
                                                        ),
                                                      ),
                                                    ),
                                                  );
                                                },
                                                child: CachedNetworkImage(
                                                  imageUrl:
                                                      user.profileImageUrl!,
                                                  fit: BoxFit.cover,
                                                  errorWidget:
                                                      (context, url, error) {
                                                        return Center(
                                                          child: Icon(
                                                            Icons.person,
                                                            size: 50,
                                                            color: appColors
                                                                .secondaryText,
                                                          ),
                                                        );
                                                      },
                                                ),
                                              )
                                            : Center(
                                                child: Icon(
                                                  Icons.person,
                                                  size: 50,
                                                  color:
                                                      appColors.secondaryText,
                                                ),
                                              ),
                                      ),
                                    ),
                                    Positioned(
                                      right: 2,
                                      bottom: 2,
                                      child: GestureDetector(
                                        onTap: _isUploadingPicture
                                            ? null
                                            : _pickAndUploadProfilePicture,
                                        child: Container(
                                          padding: const EdgeInsets.all(9),
                                          decoration: BoxDecoration(
                                            color: appColors.primaryAction,
                                            shape: BoxShape.circle,
                                            border: Border.all(
                                              color: Theme.of(
                                                context,
                                              ).scaffoldBackgroundColor,
                                              width: 3,
                                            ),
                                            boxShadow: const [
                                              BoxShadow(
                                                color: Color.fromRGBO(
                                                  0,
                                                  0,
                                                  0,
                                                  0.18,
                                                ),
                                                blurRadius: 10,
                                                offset: Offset(0, 4),
                                              ),
                                            ],
                                          ),
                                          child: _isUploadingPicture
                                              ? SizedBox(
                                                  width: 14,
                                                  height: 14,
                                                  child:
                                                      CircularProgressIndicator(
                                                        strokeWidth: 2,
                                                        color: Colors.white,
                                                      ),
                                                )
                                              : Icon(
                                                  Icons.add_a_photo,
                                                  size: 16,
                                                  color: Colors.white,
                                                ),
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 32),
                              _buildProfileDetailRow(
                                icon: Icons.person_outline,
                                title: context.tr('shipment.details.name'),
                                value: user.fullName,
                              ),
                              const SizedBox(height: 16),
                              _buildProfileDetailRow(
                                icon: Icons.phone_outlined,
                                title: context.tr('shipment.details.phone'),
                                value: user.phone,
                              ),
                              const SizedBox(height: 16),
                              _buildProfileDetailRow(
                                icon: Icons.email_outlined,
                                title: context.tr('profile.emailAddress'),
                                value:
                                    (user.email != null &&
                                        user.email!.isNotEmpty)
                                    ? user.email!
                                    : (context.tr('common.notProvided') ==
                                              'common.notProvided'
                                          ? 'Not provided'
                                          : context.tr('common.notProvided')),
                                onAction:
                                    (user.email == null || user.email!.isEmpty)
                                    ? () => _showAddEmailDialog(context, ref)
                                    : null,
                                actionLabel: 'Add Email',
                              ),
                              const SizedBox(height: 16),
                              _buildProfileDetailRow(
                                icon: Icons.business_outlined,
                                title: context.tr('profile.role'),
                                value:
                                    (user.role ??
                                            context.tr('profile.customer'))
                                        .toUpperCase(),
                              ),
                              const SizedBox(height: 16),
                              _buildProfileDetailRow(
                                icon: Icons.verified_user_outlined,
                                title: context.tr('profile.accountStatus'),
                                value:
                                    (user.status ??
                                            context.tr(
                                              'shipments.status.pending',
                                            ))
                                        .toUpperCase(),
                                valueColor: user.status == 'verified'
                                    ? Colors.green
                                    : Colors.orange,
                              ),
                              const SizedBox(height: 48),
                              OutlinedButton.icon(
                                onPressed: authState.isLoading
                                    ? null
                                    : () async {
                                        if (!mounted) return;
                                        final messenger = ScaffoldMessenger.of(
                                          context,
                                        );
                                        final logoutSuccess = context.tr(
                                          'auth.logout.success',
                                        );
                                        final result = await ref
                                            .read(authProvider.notifier)
                                            .logout();
                                        if (!mounted) return;
                                        messenger.showSnackBar(
                                          SnackBar(
                                            content: Text(
                                              result.success
                                                  ? logoutSuccess
                                                  : safeTr(context,
                                                        result.errorMessage,
                                                        fallback:
                                                            'auth.logout.local'),
                                            ),
                                            backgroundColor: result.success
                                                ? const Color(0xFF0F8A71)
                                                : Colors.orange,
                                          ),
                                        );
                                      },
                                icon: authState.isLoading
                                    ? const SizedBox(
                                        width: 18,
                                        height: 18,
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                        ),
                                      )
                                    : const Icon(Icons.logout, size: 20),
                                label: Text(context.tr('auth.logout')),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: const Color(0xFFB63E49),
                                  side: const BorderSide(
                                    color: Color(0xFFB63E49),
                                  ),
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 18,
                                  ),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(32),
                                  ),
                                  minimumSize: const Size.fromHeight(56),
                                ),
                              ),
                              const SizedBox(height: 40),
                            ],
                          ),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _showAddEmailDialog(BuildContext context, WidgetRef ref) async {
    final controller = TextEditingController();
    final formKey = GlobalKey<FormState>();
    bool isSubmitting = false;

    await showDialog(
      context: context,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            final appColors = context.appColors;
            return AlertDialog(
              backgroundColor: appColors.surface,
              title: Text(
                context.tr('profile.emailAddress'),
                style: TextStyle(color: appColors.primaryText),
              ),
              content: Form(
                key: formKey,
                child: TextFormField(
                  controller: controller,
                  keyboardType: TextInputType.emailAddress,
                  style: TextStyle(color: appColors.primaryText),
                  decoration: InputDecoration(
                    hintText: 'example@email.com',
                    hintStyle: TextStyle(color: appColors.secondaryText),
                    enabledBorder: OutlineInputBorder(
                      borderSide: BorderSide(color: appColors.outline),
                    ),
                    focusedBorder: OutlineInputBorder(
                      borderSide: BorderSide(color: appColors.accent, width: 2),
                    ),
                  ),
                  validator: (value) {
                    if (value == null || value.trim().isEmpty) {
                      return 'Required';
                    }
                    if (!value.contains('@') || !value.contains('.')) {
                      return 'Invalid email';
                    }
                    return null;
                  },
                ),
              ),
              actions: [
                TextButton(
                  onPressed: isSubmitting
                      ? null
                      : () => Navigator.pop(dialogContext),
                  child: Text(
                    'Cancel',
                    style: TextStyle(color: appColors.secondaryText),
                  ),
                ),
                ElevatedButton(
                  onPressed: isSubmitting
                      ? null
                      : () async {
                          if (formKey.currentState?.validate() ?? false) {
                            setDialogState(() => isSubmitting = true);

                            final token = await ref
                                .read(authProvider.notifier)
                                .getValidAccessToken();
                            if (token != null) {
                              final repository = ref.read(
                                profileRepositoryProvider,
                              );
                              final result = await repository.updateProfile(
                                accessToken: token,
                                profile: {'email': controller.text.trim()},
                              );
                              if (result.success) {
                                ref.invalidate(profileProvider);
                                if (context.mounted) {
                                  Navigator.pop(dialogContext);
                                }
                              } else {
                                if (context.mounted) {
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        result.message != null
                                            ? safeTr(context, result.message)
                                            : context.tr('error.generic'),
                                      ),
                                    ),
                                  );
                                }
                                setDialogState(() => isSubmitting = false);
                              }
                            } else {
                              setDialogState(() => isSubmitting = false);
                            }
                          }
                        },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: appColors.primaryAction,
                    foregroundColor: Colors.white,
                  ),
                  child: isSubmitting
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(
                            color: Colors.white,
                            strokeWidth: 2,
                          ),
                        )
                      : const Text('Save'),
                ),
              ],
            );
          },
        );
      },
    );
  }

  Widget _buildGuestView(BuildContext context, var appColors) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 32),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Container(
              width: 80,
              height: 80,
              decoration: BoxDecoration(
                color: appColors.accent.withValues(alpha: 0.1),
                shape: BoxShape.circle,
              ),
              child: Icon(
                Icons.person_outline,
                color: appColors.accent,
                size: 40,
              ),
            ),
            const SizedBox(height: 24),
            Text(
              context.tr('profile.guest.title'),
              textAlign: TextAlign.center,
              style: TextStyle(
                color: appColors.primaryText,
                fontSize: 18,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              context.tr('profile.guest.subtitle'),
              textAlign: TextAlign.center,
              style: TextStyle(color: appColors.secondaryText, fontSize: 14),
            ),
            const SizedBox(height: 32),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: () => Navigator.pushNamed(context, '/login'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: appColors.primaryAction,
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
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton(
                onPressed: () => Navigator.pushNamed(context, '/signup'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: appColors.accent,
                  side: BorderSide(color: appColors.accent),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(18),
                  ),
                  padding: const EdgeInsets.symmetric(vertical: 18),
                ),
                child: Text(
                  context.tr('common.createAccount'),
                  style: TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildProfileDetailRow({
    required IconData icon,
    required String title,
    required String value,
    Color? valueColor,
    VoidCallback? onAction,
    String? actionLabel,
  }) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: context.appColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: context.appColors.outline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: context.appColors.surfaceVariant,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(icon, color: context.appColors.accent, size: 24),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: TextStyle(
                        color: context.appColors.secondaryText,
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      value,
                      style: TextStyle(
                        color: valueColor ?? context.appColors.primaryText,
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (onAction != null) ...[
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: onAction,
              style: ElevatedButton.styleFrom(
                backgroundColor: context.appColors.primaryAction,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
                elevation: 0,
              ),
              child: Text(actionLabel ?? 'Action'),
            ),
          ],
        ],
      ),
    );
  }
}
