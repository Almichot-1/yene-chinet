import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import '../../../../core/api_client.dart';
import '../../../../core/app_routes.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../data/driver_repository.dart';
import '../../models/driver_profile.dart';

class ProfileScreen extends ConsumerStatefulWidget {
  const ProfileScreen({super.key});

  @override
  ConsumerState<ProfileScreen> createState() => _ProfileScreenState();
}

class _ProfileScreenState extends ConsumerState<ProfileScreen> {
  bool _isLoading = true;
  bool _isUploadingImage = false;
  DriverProfile? _driver;
  List<Map<String, dynamic>> _vehicles = [];
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadUser();
  }

  Future<void> _loadUser({bool isPullToRefresh = false}) async {
    if (!isPullToRefresh) {
      setState(() {
        _isLoading = true;
        _error = null;
      });
    }

    final authState = ref.read(authProvider);
    if (authState.status != AuthStatus.authenticated) {
      setState(() {
        _error = context.tr('profile_error_not_auth');
        _isLoading = false;
      });
      return;
    }

    // Try to load full driver profile from backend
    try {
      final repository = ref.read(driverRepositoryProvider);
      final driver = await repository.getMyDriverProfile();
      if (!mounted) return;
      if (driver != null) {
        // Fetch vehicles separately — failure here shouldn't discard the profile.
        List<Map<String, dynamic>> vehicles = [];
        try {
          vehicles = await repository.getMyVehicles();
        } catch (e) {
          if (kDebugMode) {
            debugPrint('ProfileScreen: vehicle fetch failed (profile retained): $e');
          }
        }
        if (!mounted) return;
        setState(() {
          _driver = driver;
          _vehicles = vehicles;
          _isLoading = false;
        });
        return;
      }
    } catch (e) {
      if (kDebugMode) debugPrint('ProfileScreen: backend profile fetch failed: $e');
      if (isPullToRefresh && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('profile_refresh_error'))),
        );
      }
    }

    // Fallback: build a partial profile from stored session user data
    // so the screen shows basic info (name, phone, email) and the
    // "Complete Verification" button even without a backend driver profile.
    try {
      final storage = ref.read(authSessionProvider);
      final storedUser = storage.user;
      if (storedUser != null) {
        final fallback = DriverProfile.fromJson(storedUser);
        if (!mounted) return;
        setState(() {
          _driver = fallback;
          _vehicles = [];
          _isLoading = false;
        });
        return;
      }
    } catch (_) {
      // Stored user not available — fall through to error
    }

    if (!mounted) return;
    setState(() {
      _error =
          context.tr('profile_error_fetch');
      _isLoading = false;
    });
  }

  Future<void> _pickProfileImage() async {
    if (_isUploadingImage) {
      return;
    }

    final picker = ImagePicker();
    XFile? pickedFile;
    try {
      pickedFile = await picker.pickImage(
        source: ImageSource.gallery,
        imageQuality: 85,
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('common_read_err'))),
        );
      }
      return;
    }

    if (!mounted) return;

    if (pickedFile == null) {
      return;
    }

    setState(() {
      _isUploadingImage = true;
      _error = null;
    });

    try {
      final repository = ref.read(driverRepositoryProvider);
      // Pre-signed upload returns a storage key; the server stores it as
      // profilePhotoKey. Preview the picked file locally.
      final photoKey = await repository.uploadToImgBB(
        pickedFile,
        extra: const {'type': 'PROFILE_PHOTO'},
      );
      await repository.setProfilePictureUrl(photoKey);
      final localPath = pickedFile.path;

      if (!mounted) {
        return;
      }

      await _loadUser();

      if (!mounted) return;

      setState(() {
        _isUploadingImage = false;
      });

      if (!mounted) return;

      showDialog(
        context: context,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
          ),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              ClipOval(
                child: Image.file(
                  File(localPath),
                  width: 120,
                  height: 120,
                  fit: BoxFit.cover,
                  errorBuilder: (_, __, ___) => Container(
                    width: 120,
                    height: 120,
                    color: context.appColors.outline,
                    child: const Icon(Icons.person_rounded, size: 60),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Text(
                context.tr('profile_picture_updated'),
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 16,
                  color: context.appColors.primaryText,
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: Text(context.tr('common_ok')),
            ),
          ],
        ),
      );
    } catch (e) {
      if (!mounted) {
        return;
      }

      setState(() {
        _isUploadingImage = false;
      });

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            context.tr('profile_picture_update_failed'),
          ),
        ),
      );
    }
  }

  Future<void> _logout() async {
    final should = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(context.tr('profile_logout')),
        content: Text(context.tr('profile_logout_confirm')),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(context.tr('common_cancel')),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(context.tr('profile_logout')),
          ),
        ],
      ),
    );

    if (should != true) return;

    await ref.read(authProvider.notifier).logout();
    if (!mounted) return;
    Navigator.pushNamedAndRemoveUntil(context, '/login', (route) => false);
  }

  void _viewProfilePicture(String? imageUrl) {
    if (imageUrl == null || imageUrl.isEmpty) return;

    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: Colors.transparent,
        insetPadding: const EdgeInsets.all(16),
        child: Stack(
          alignment: Alignment.center,
          children: [
            InteractiveViewer(
              clipBehavior: Clip.none,
              child: ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: Image.network(
                  imageUrl,
                  fit: BoxFit.contain,
                  errorBuilder: (_, __, ___) => const Center(
                    child: Icon(Icons.error_outline, size: 48, color: Colors.white),
                  ),
                ),
              ),
            ),
            Positioned(
              top: 0,
              right: 0,
              child: IconButton(
                icon: const Icon(Icons.close, color: Colors.white, size: 30),
                onPressed: () => Navigator.of(ctx).pop(),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_isLoading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (_error != null) {
      return Center(child: Text(_error!));
    }

    final colors = context.appColors;
    final driver = _driver;
    final fullName = driver?.fullName ?? context.tr('profile_unknown_user');
    final phone = driver?.phone ?? '';
    final email = driver?.email;
    final profileImageUrl = driver?.profileImageUrl;
    final role = driver?.role ?? '';

    final rating = driver?.ratingLabel ?? '—';
    final isVerified = driver?.isVerified ?? false;
    final isRejected = driver?.isRejected ?? false;

    final verifyColor = isVerified
        ? Colors.green
        : isRejected
            ? colors.danger
            : colors.accent;
    final verifyIcon = isVerified
        ? Icons.check_circle
        : isRejected
            ? Icons.gpp_maybe_rounded
            : Icons.info_outline;
    final verifyLabel = isVerified
        ? context.tr('profile_verified')
        : isRejected
            ? context.tr('profile_rejected')
            : context.tr('profile_pending_review');

    final nationalIdStatus =
        driver?.documentStatusFor('national_id') ?? 'unverified';
    final licenseStatus =
        driver?.documentStatusFor('driver_license') ?? 'unverified';
    final allDocumentsVerified =
        nationalIdStatus == 'verified' && licenseStatus == 'verified';

    final licenseNumber = driver?.licenseNumber ?? '';
    final nationalIdNumber = driver?.nationalIdNumber ?? '';

    final completedTrips = driver?.completedTrips ?? 0;
    final driverStatusLevel = driver?.onlineStatus == true ? 1 : 0;

    return RefreshIndicator(
      onRefresh: () => _loadUser(isPullToRefresh: true),
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24.0),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            // No large header, relying on global AppBar
            const SizedBox(height: 24),

            // Driver Info Card
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: colors.surface,
                borderRadius: BorderRadius.circular(24),
                boxShadow: AppShadows.heavy,
              ),
              child: Column(
                children: [
                  Row(
                    children: [
                      Stack(
                        children: [
                          Container(
                            width: 80,
                            height: 80,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: colors.selectedSurface,
                                width: 4,
                              ),
                            ),
                            child: GestureDetector(
                              onTap: () => _viewProfilePicture(profileImageUrl),
                              child: ClipOval(
                                child:
                                    profileImageUrl != null &&
                                        profileImageUrl.isNotEmpty
                                    ? Image.network(
                                        profileImageUrl,
                                        fit: BoxFit.cover,
                                        errorBuilder:
                                            (context, error, stackTrace) =>
                                                Container(
                                                  color: colors.outline,
                                                  alignment: Alignment.center,
                                                  child: Icon(
                                                    Icons.person_rounded,
                                                    color: colors.secondaryText,
                                                    size: 34,
                                                  ),
                                                ),
                                      )
                                    : Container(
                                        color: colors.outline,
                                        alignment: Alignment.center,
                                        child: Icon(
                                          Icons.person_rounded,
                                          color: colors.secondaryText,
                                          size: 34,
                                        ),
                                      ),
                              ),
                            ),
                          ),
                          Positioned(
                            right: 0,
                            bottom: 0,
                            child: GestureDetector(
                              onTap: _isUploadingImage
                                  ? null
                                  : _pickProfileImage,
                              child: Container(
                                width: 28,
                                height: 28,
                                decoration: BoxDecoration(
                                  color: colors.primaryAction,
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: colors.surface,
                                    width: 2,
                                  ),
                                ),
                                child: _isUploadingImage
                                    ? const Padding(
                                        padding: EdgeInsets.all(7),
                                        child: CircularProgressIndicator(
                                          strokeWidth: 2,
                                          color: Colors.white,
                                        ),
                                      )
                                    : const Icon(
                                        Icons.camera_alt_rounded,
                                        color: Colors.white,
                                        size: 14,
                                      ),
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(width: 20),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              fullName,
                              style: TextStyle(
                                fontSize: 22,
                                fontWeight: FontWeight.w900,
                                color: colors.primaryText,
                              ),
                            ),
                            const SizedBox(height: 6),
                            // Intentionally left blank here - rating/role/verified
                            // will be shown under contact details as requested.
                          ],
                        ),
                      ),
                    ],
                  ),
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 20),
                    child: Divider(color: colors.outline),
                  ),
                  // Contact Info
                  _buildContactItem(
                    Icons.phone_outlined,
                    phone,
                    color: colors.accent,
                  ),
                  const SizedBox(height: 12),
                  // Rating, role and verified placed under phone & email
                  Row(
                    children: [
                      Icon(Icons.star_rounded, color: colors.accent, size: 18),
                      const SizedBox(width: 8),
                      Text(
                        rating,
                        style: TextStyle(
                          color: colors.primaryText.withOpacity(0.8),
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(width: 16),
                      Text(
                        role.isNotEmpty ? role : '—',
                        style: TextStyle(
                          color: colors.secondaryText,
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(width: 16),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        decoration: BoxDecoration(
                          color: verifyColor.withOpacity(0.1),
                          borderRadius: BorderRadius.circular(20),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              verifyIcon,
                              color: verifyColor,
                              size: 12,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              verifyLabel,
                              style: TextStyle(
                                color: verifyColor,
                                fontWeight: FontWeight.w800,
                                fontSize: 11,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),

            const SizedBox(height: 20),

            // Stats Row
            Row(
              children: [
                Expanded(
                  child: _buildSmallStatCard(
                    icon: Icons.local_shipping_outlined,
                    value: completedTrips.toString(),
                    label: context.tr('profile_completed_trips'),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: _buildSmallStatCard(
                    icon: Icons.workspace_premium_outlined,
                    value: driver?.onlineStatus == true 
                        ? context.tr('profile_status_online') 
                        : context.tr('profile_status_offline'),
                    label: context.tr('profile_driver_status'),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 24),

            // My Vehicles
            _buildDetailSection(
              icon: Icons.local_shipping_rounded,
              title: context.tr('profile_vehicle_info'),
              children: [
                if (_vehicles.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Text(
                      context.tr('profile_no_vehicles'),
                      style: TextStyle(
                        color: colors.secondaryText,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  )
                else
                  ..._vehicles.asMap().entries.expand((entry) {
                    final index = entry.key;
                    final vehicle = entry.value;
                    final isLast = index == _vehicles.length - 1;
                    return [
                      _buildVehicleCard(vehicle),
                      if (!isLast)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 12),
                          child: Divider(height: 1, color: colors.outline),
                        ),
                    ];
                  }),
              ],
            ),

            const SizedBox(height: 20),

            // Documents Card (default to unverified; will update when user verifies)
            _buildDetailSection(
              icon: Icons.folder_shared_rounded,
              title: context.tr('profile_documents'),
              children: [
                _buildDocumentRow(
                  icon: Icons.badge_outlined,
                  title: context.tr('profile_drivers_license'),
                  expiry: licenseNumber.isNotEmpty
                      ? '${context.tr('profile_license_no')}$licenseNumber'
                      : '',
                  status: licenseStatus,
                  rejectionReason: driver?.rejectionReasonFor('driver_license'),
                ),
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 12),
                  child: Divider(height: 1, color: colors.outline),
                ),
                _buildDocumentRow(
                  icon: Icons.credit_card_outlined,
                  title: context.tr('profile_national_id'),
                  expiry: nationalIdNumber.isNotEmpty
                      ? '${context.tr('profile_national_id_no')}$nationalIdNumber'
                      : '',
                  status: nationalIdStatus,
                  rejectionReason: driver?.rejectionReasonFor('national_id'),
                ),
              ],
            ),

            const SizedBox(height: 32),

            if (!allDocumentsVerified) ...[
              // Update Button
              // Action Buttons
              ElevatedButton.icon(
                onPressed: () async {
                  await Navigator.pushNamed(context, AppRoutes.verification);
                  if (mounted) _loadUser(isPullToRefresh: true);
                },
                icon: const Icon(Icons.verified_user_rounded, size: 22),
                label: Text(
                  context.tr('profile_complete_verification'),
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
                ),
                style: ElevatedButton.styleFrom(
                  backgroundColor: colors.selectedSurface,
                  foregroundColor: colors.primaryAction,
                  minimumSize: const Size(double.infinity, 60),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                  elevation: 0,
                ),
              ),

              const SizedBox(height: 16),
            ],

            ElevatedButton.icon(
              onPressed: () {
                // TODO: Uncomment this verification check block when ready for production.
                // For now, we bypass it for showcasing/testing purposes.
                /*
              if (licenseNumber.isEmpty || nationalIdNumber.isEmpty) {
                showDialog(
                  context: context,
                  builder: (ctx) => AlertDialog(
                    backgroundColor: colors.surface,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(20),
                    ),
                    title: Row(
                      children: [
                        Icon(Icons.gpp_maybe_rounded, color: colors.danger, size: 28),
                        const SizedBox(width: 8),
                        Text(
                          'Verification Required',
                          style: TextStyle(
                            color: colors.primaryText,
                            fontWeight: FontWeight.w800,
                            fontSize: 18,
                          ),
                        ),
                      ],
                    ),
                    content: Text(
                      'Please complete your Identity Verification first so that your driver profile is registered on the backend before adding a vehicle.',
                      style: TextStyle(
                        color: colors.secondaryText,
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        height: 1.5,
                      ),
                    ),
                    actions: [
                      TextButton(
                        onPressed: () => Navigator.pop(ctx),
                        child: Text(
                          context.tr('common_ok'),
                          style: TextStyle(
                            color: colors.primaryAction,
                            fontWeight: FontWeight.w800,
                            fontSize: 15,
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              } else {
                Navigator.pushNamed(context, '/vehicle-info');
              }
              */
                Navigator.pushNamed(context, '/vehicle-info');
              },
              icon: const Icon(Icons.add_circle_outline_rounded, size: 20),
              label: Text(
                context.tr('profile_add_vehicle'),
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16),
              ),
              style: ElevatedButton.styleFrom(
                backgroundColor: colors.primaryAction,
                foregroundColor: Colors.white,
                minimumSize: const Size(double.infinity, 60),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                ),
                elevation: 4,
                shadowColor: colors.primaryAction.withOpacity(0.3),
              ),
            ),

            const SizedBox(height: 16),

            // Logout Button
            OutlinedButton.icon(
              onPressed: _logout,
              icon: Icon(Icons.logout_rounded, size: 20, color: colors.danger),
              label: Text(
                context.tr('profile_logout'),
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 16,
                  color: colors.danger,
                ),
              ),
              style: OutlinedButton.styleFrom(
                side: BorderSide(color: colors.danger),
                foregroundColor: colors.danger,
                minimumSize: const Size(double.infinity, 56),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(14),
                ),
              ),
            ),

            const SizedBox(height: 40),
          ],
        ),
      ),
    );
  }

  Widget _buildContactItem(IconData icon, String text, {Color? color}) {
    final colors = context.appColors;
    return Row(
      children: [
        Icon(icon, size: 20, color: color ?? colors.secondaryText),
        const SizedBox(width: 12),
        Text(
          text,
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w600,
            color: colors.primaryText,
          ),
        ),
      ],
    );
  }

  Widget _buildSmallStatCard({
    required IconData icon,
    required String value,
    required String label,
  }) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.symmetric(vertical: 24),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(24),
        boxShadow: AppShadows.medium,
      ),
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: colors.selectedSurface,
              shape: BoxShape.circle,
            ),
            child: Icon(icon, color: colors.accent, size: 20),
          ),
          const SizedBox(height: 16),
          Text(
            value,
            style: TextStyle(
              fontSize: 28,
              fontFamily: 'Serif',
              fontWeight: FontWeight.w900,
              color: colors.primaryText,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            label,
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w800,
              color: colors.secondaryText,
              letterSpacing: 0.5,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildDetailSection({
    required IconData icon,
    required String title,
    required List<Widget> children,
  }) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: colors.outline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, color: colors.accent, size: 20),
              const SizedBox(width: 12),
              Text(
                title,
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                  color: colors.primaryText,
                ),
              ),
            ],
          ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: Divider(height: 1, color: colors.outline),
          ),
          ...children,
        ],
      ),
    );
  }

  Widget _buildVehicleCard(Map<String, dynamic> vehicle) {
    final colors = context.appColors;
    final imageUrl = vehicle['imageUrl']?.toString();
    final plateNumber = vehicle['plateNumber']?.toString() ?? '—';
    final vehicleTypeRaw = vehicle['vehicleType']?.toString();
    final vehicleType = vehicleTypeRaw != null ? context.tr('vehicle_type_${vehicleTypeRaw.toLowerCase()}') : '—';
    final brand = vehicle['brand']?.toString() ?? '—';
    final model = vehicle['model']?.toString() ?? '—';
    final year = vehicle['year']?.toString() ?? '—';
    final capacityKg = vehicle['capacityKg']?.toString() ?? '—';
    final capacityM3 = vehicle['capacityM3']?.toString() ?? '—';
    final statusRaw = vehicle['status']?.toString();
    final status = statusRaw != null ? context.tr('vehicle_status_$statusRaw') : 'UNKNOWN';
    final vin = vehicle['vin']?.toString().trim() ?? '';
    final ownershipFileUrl = vehicle['ownershipFileUrl']?.toString();
    final insuranceFileUrl = vehicle['insuranceFileUrl']?.toString();

    final isActive = statusRaw?.toLowerCase() == 'active';

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.pageBackground,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: colors.outline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 56,
                height: 56,
                decoration: BoxDecoration(
                  color: colors.selectedSurface,
                  borderRadius: BorderRadius.circular(14),
                ),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(14),
                  child: imageUrl != null && imageUrl.isNotEmpty
                      ? Image.network(
                          imageUrl,
                          fit: BoxFit.cover,
                          errorBuilder: (context, error, stackTrace) {
                            return Icon(
                              Icons.local_shipping_rounded,
                              color: colors.accent,
                              size: 28,
                            );
                          },
                        )
                      : Icon(
                          Icons.local_shipping_rounded,
                          color: colors.accent,
                          size: 28,
                        ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            '$brand $model',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w900,
                              color: colors.primaryText,
                            ),
                          ),
                        ),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: isActive
                                ? Colors.green.withOpacity(0.1)
                                : colors.accent.withOpacity(0.1),
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            status.toUpperCase(),
                            style: TextStyle(
                              color: isActive ? Colors.green : colors.accent,
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '$vehicleType • $plateNumber',
                      style: TextStyle(
                        color: colors.secondaryText,
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              _buildVehicleChip('${context.tr('vehicle_year')}: $year'),
              _buildVehicleChip('${context.tr('vehicle_capacity')}: $capacityKg kg'),
              _buildVehicleChip('${context.tr('vehicle_volume')}: $capacityM3 m3'),
              if (vin.isNotEmpty)
                _buildVehicleChip('${context.tr('vehicle_vin')}: $vin'),
            ],
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: _buildVehicleLinkItem(
                  label: context.tr('vehicle_info_ownership_file'),
                  value: ownershipFileUrl,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _buildVehicleLinkItem(
                  label: context.tr('vehicle_info_insurance_label'),
                  value: insuranceFileUrl,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildVehicleChip(String text) {
    final colors = context.appColors;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: colors.outline),
      ),
      child: Text(
        text,
        style: TextStyle(
          color: colors.secondaryText,
          fontSize: 12,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }

  Widget _buildVehicleLinkItem({required String label, String? value}) {
    final colors = context.appColors;
    final hasValue = value != null && value.isNotEmpty;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: colors.outline),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              color: colors.secondaryText,
              fontSize: 12,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            hasValue ? context.tr('profile_vehicle_uploaded') : context.tr('profile_vehicle_not_uploaded'),
            style: TextStyle(
              color: hasValue ? Colors.green : colors.accent,
              fontSize: 13,
              fontWeight: FontWeight.w800,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildDocumentRow({
    required IconData icon,
    required String title,
    required String expiry,
    String? status,
    String? rejectionReason,
  }) {
    final colors = context.appColors;
    Color statusColor = colors.accent;
    String statusLabel = context.tr('profile_pending');
    if (status != null) {
      final s = status.toLowerCase();
      if (s == 'verified') {
        statusColor = Colors.green;
        statusLabel = context.tr('profile_verified');
      } else if (s == 'rejected') {
        statusColor = colors.danger;
        statusLabel = context.tr('profile_rejected');
      } else if (s == 'expired') {
        statusColor = Colors.orange;
        statusLabel = context.tr('profile_expired');
      } else if (s == 'pending') {
        statusColor = colors.accent;
        statusLabel = context.tr('profile_pending');
      } else {
        statusColor = colors.accent;
        statusLabel = status[0].toUpperCase() + status.substring(1);
      }
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: colors.selectedSurface,
            borderRadius: BorderRadius.circular(12),
          ),
          child: Icon(icon, color: colors.accent, size: 20),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 15,
                  color: colors.primaryText,
                ),
              ),
              Text(
                expiry,
                style: TextStyle(
                  color: colors.secondaryText,
                  fontSize: 12,
                  fontWeight: FontWeight.w500,
                ),
              ),
              if (rejectionReason != null &&
                  rejectionReason.isNotEmpty &&
                  status?.toLowerCase() == 'rejected') ...[
                const SizedBox(height: 4),
                Text(
                  context
                      .tr('profile_rejection_reason')
                      .replaceAll('{reason}', rejectionReason),
                  style: TextStyle(
                    color: colors.danger,
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(width: 12),
        // Status badge aligned to the right
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: statusColor.withOpacity(0.12),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: statusColor.withOpacity(0.2)),
          ),
          child: Text(
            statusLabel,
            style: TextStyle(
              color: statusColor,
              fontWeight: FontWeight.w800,
              fontSize: 12,
            ),
          ),
        ),
      ],
    );
  }
}
