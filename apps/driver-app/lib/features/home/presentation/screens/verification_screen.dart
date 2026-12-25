
import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/api_client.dart';
import '../../../../core/api_exceptions.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/safe_tr.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../data/driver_repository.dart';

class VerificationScreen extends ConsumerStatefulWidget {
  const VerificationScreen({super.key});

  @override
  ConsumerState<VerificationScreen> createState() =>
      _VerificationScreenState();
}

class _VerificationScreenState extends ConsumerState<VerificationScreen> {

  final TextEditingController _nationalIdController = TextEditingController();
  final TextEditingController _licenseNumberController =
      TextEditingController();

  String? _idFrontName;
  String? _idBackName;
  String? _licenseFrontName;
  String? _licenseBackName;
  String? _idFrontUrl;
  String? _idBackUrl;
  String? _licenseFrontUrl;
  String? _licenseBackUrl;

  bool _isUploading = false;
  bool _isSubmitting = false;
  String? _error;
  String? _nationalIdError;
  String? _licenseNumberError;

  @override
  void dispose() {
    _nationalIdController.dispose();
    _licenseNumberController.dispose();
    super.dispose();
  }

  Future<void> _pickFile(String type) async {
    if (_isUploading || _isSubmitting) {
      return;
    }

    final FilePickerResult? result;
    try {
      result = await FilePicker.platform.pickFiles(
        type: FileType.image,
        withData: true,
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('common_read_err'))),
        );
      }
      return;
    }

    if (result == null || result.files.isEmpty) {
      return;
    }

    final file = result.files.single;
    final bytes = file.bytes;
    if (bytes == null || bytes.isEmpty) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('common_read_err'))),
        );
      }
      return;
    }

    if (!mounted) return;

    setState(() {
      _isUploading = true;
      _error = null;
    });

    try {
      final uploadedUrl = await _uploadToImgBB(
        fileName: file.name,
        bytes: bytes,
      );

      if (!mounted) {
        return;
      }

      setState(() {
        switch (type) {
          case 'id_front':
            _idFrontName = file.name;
            _idFrontUrl = uploadedUrl;
            break;
          case 'id_back':
            _idBackName = file.name;
            _idBackUrl = uploadedUrl;
            break;
          case 'license_front':
            _licenseFrontName = file.name;
            _licenseFrontUrl = uploadedUrl;
            break;
          case 'license_back':
            _licenseBackName = file.name;
            _licenseBackUrl = uploadedUrl;
            break;
        }
        _isUploading = false;
      });

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('common_upload_success'))),
      );
    } catch (e) {
      if (!mounted) {
        return;
      }

      setState(() {
        _isUploading = false;
        _error = NetworkErrorMapper.displayMessage(
          e,
          translate: (key) => context.tr(key),
        );
      });

      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(
        content: Text(
          NetworkErrorMapper.displayMessage(
            e,
            translate: (key) => context.tr(key),
          ),
        ),
      ));
    }
  }

  /// Uploads through a pre-signed URL (Supply, bucket yc-kyc) and returns the
  /// storage key that registerDriver links as a KYC document.
  Future<String> _uploadToImgBB({
    required String fileName,
    required List<int> bytes,
  }) {
    return ref.read(driverRepositoryProvider).uploadToImgBBFromBytes(
          fileName: fileName,
          bytes: bytes,
        );
  }

  Future<void> _submitVerification() async {
    if (_isUploading || _isSubmitting) {
      return;
    }

    final nationalIdNumber = _nationalIdController.text.trim();
    final licenseNumber = _licenseNumberController.text.trim();
    final colors = context.appColors;

    setState(() {
      _nationalIdError = null;
      _licenseNumberError = null;
      _error = null;
    });

    bool hasLocalError = false;
    if (nationalIdNumber.isEmpty) {
      setState(() => _nationalIdError = context.tr('verification_national_id_req'));
      hasLocalError = true;
    }
    if (licenseNumber.isEmpty) {
      setState(() => _licenseNumberError = context.tr('verification_license_req'));
      hasLocalError = true;
    }

    if (hasLocalError) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('common_form_err')),
          backgroundColor: colors.danger,
        ),
      );
      return;
    }

    if (_idFrontUrl == null ||
        _idBackUrl == null ||
        _licenseFrontUrl == null ||
        _licenseBackUrl == null) {
      setState(() {
        _error = context.tr('verification_docs_error');
      });
      return;
    }

    setState(() {
      _isSubmitting = true;
      _error = null;
    });

    try {
      final repo = ref.read(driverRepositoryProvider);
      final data = await repo.registerDriver({
        'nationalIdNumber': nationalIdNumber,
        'licenseNumber': licenseNumber,
        'organizationId': null,
        'activeVehicleId': null,
        'documents': {
          'nationalIdFrontUrl': _idFrontUrl,
          'nationalIdBackUrl': _idBackUrl,
          'licenseFrontUrl': _licenseFrontUrl,
          'licenseBackUrl': _licenseBackUrl,
        },
      });

      if (data != null) {
        final storage = ref.read(authSessionProvider);
        final currentToken = storage.accessToken;
        if (currentToken == null || currentToken.isEmpty) return;

        final currentUser = storage.user ?? <String, dynamic>{};
        final updatedUser = {
          ...currentUser,
          ...data,
          'nationalIdNumber': nationalIdNumber,
          'licenseNumber': licenseNumber,
          'documents': data['documents'] ?? <dynamic>[],
        };

        await storage.saveSession(
          user: updatedUser,
          tokens: {
            'access': {'token': currentToken},
            if (storage.refreshToken case final rt?)
              'refresh': {'token': rt},
          },
        );
      }

      if (!mounted) {
        return;
      }

      setState(() {
        _isSubmitting = false;
      });

      if (!mounted) return;

      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => AlertDialog(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          title: Row(
            children: [
              Icon(Icons.hourglass_top_rounded, color: context.appColors.accent),
              const SizedBox(width: 10),
              Text(context.tr('verification_complete')),
            ],
          ),
          content: Text(
            context.tr('verification_success_desc'),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(),
              child: Text(context.tr('common_got_it')),
            ),
          ],
        ),
      );

      Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (!mounted) {
        return;
      }

      final rawMsg = NetworkErrorMapper.displayMessage(e, translate: (k) => context.tr(k));
      final msg = safeTr(context, rawMsg);
      final lowerMsg = msg.toLowerCase();
      setState(() {
        _isSubmitting = false;
        if (lowerMsg.contains('nationalid') ||
            lowerMsg.contains('national id')) {
          _nationalIdError = msg;
        } else if (lowerMsg.contains('license')) {
          _licenseNumberError = msg;
        } else {
          _error = msg;
        }
      });

      if (!mounted) {
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(msg)),
      );
    } catch (e) {
      if (!mounted) {
        return;
      }

      setState(() {
        _isSubmitting = false;
        _error = '${context.tr('verification_failed')} ${NetworkErrorMapper.displayMessage(e, translate: (ke) => context.tr(ke))}';
      });

      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(
        content: Text(
          '${context.tr('verification_failed')} ${NetworkErrorMapper.displayMessage(e, translate: (ke) => context.tr(ke))}',
        ),
      ));
    }
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
              child: PageHeader(titleKey: 'verification_title')),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 24.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SizedBox(height: 8),
                    Text(
                      context.tr('verification_docs_complete'),
                      style: TextStyle(
                        fontSize: 24,
                        fontWeight: FontWeight.w800,
                        color: colors.primaryText,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      context.tr('verification_docs_desc'),
                      style: TextStyle(
                        fontSize: 14,
                        color: colors.secondaryText,
                        fontWeight: FontWeight.w500,
                        height: 1.5,
                      ),
                    ),
                    const SizedBox(height: 32),

                    TextField(
                      controller: _nationalIdController,
                      style: TextStyle(color: colors.primaryText),
                      decoration: InputDecoration(
                        labelText: context.tr('verification_id_label'),
                        labelStyle: TextStyle(color: _nationalIdError != null ? colors.danger : null),
                        hintText: context.tr('verification_id_hint'),
                        filled: true,
                        fillColor: colors.surface,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(16),
                          borderSide: BorderSide(
                            color: _nationalIdError != null ? colors.danger : colors.outline,
                            width: _nationalIdError != null ? 2.0 : 1.0,
                          ),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(
                    color: _nationalIdError != null ? colors.danger : colors.outline,
                    width: _nationalIdError != null ? 2.0 : 1.0,
                  ),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(
                    color: _nationalIdError != null ? colors.danger : colors.primaryAction,
                    width: 2.0,
                  ),
                ),
              ),
            ),
            if (_nationalIdError != null) ...[
              const SizedBox(height: 6),
              Text(
                _nationalIdError!,
                style: TextStyle(color: colors.danger, fontSize: 11, fontWeight: FontWeight.w600),
              ),
            ],
            const SizedBox(height: 16),
            TextField(
              controller: _licenseNumberController,
              style: TextStyle(color: colors.primaryText),
              decoration: InputDecoration(
                labelText: context.tr('verification_license_label'),
                labelStyle: TextStyle(color: _licenseNumberError != null ? colors.danger : null),
                hintText: context.tr('verification_license_hint'),
                filled: true,
                fillColor: colors.surface,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(
                    color: _licenseNumberError != null ? colors.danger : colors.outline,
                    width: _licenseNumberError != null ? 2.0 : 1.0,
                  ),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(
                    color: _licenseNumberError != null ? colors.danger : colors.outline,
                    width: _licenseNumberError != null ? 2.0 : 1.0,
                  ),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(
                    color: _licenseNumberError != null ? colors.danger : colors.primaryAction,
                    width: 2.0,
                  ),
                ),
              ),
            ),
            if (_licenseNumberError != null) ...[
              const SizedBox(height: 6),
              Text(
                _licenseNumberError!,
                style: TextStyle(color: colors.danger, fontSize: 11, fontWeight: FontWeight.w600),
              ),
            ],
            const SizedBox(height: 32),

            // National ID Section
            _buildSectionHeader(context.tr('verification_national_id')),
            const SizedBox(height: 12),
            Text(
              context.tr('verification_subtitle'),
              style: TextStyle(
                fontSize: 13,
                color: colors.secondaryText,
                height: 1.4,
              ),
            ),
            const SizedBox(height: 12),
            ElevatedButton.icon(
              onPressed: () async {
                final verified =
                    await Navigator.pushNamed(
                          context,
                          '/national-id-verification',
                        )
                        as bool?;
                if (verified == true && mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    SnackBar(content: Text(context.tr('verification_success')),
                    ),
                  );
                }
              },
              icon: const Icon(Icons.verified_user_rounded, size: 20),
              label: Text(context.tr('verification_btn')),
              style: ElevatedButton.styleFrom(
                backgroundColor: colors.primaryAction,
                foregroundColor: Colors.white,
                minimumSize: const Size(double.infinity, 52),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                ),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: _buildUploadBox(
                    context.tr('verification_front_side'),
                    _idFrontName,
                    () => _pickFile('id_front'),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: _buildUploadBox(
                    context.tr('verification_back_side'),
                    _idBackName,
                    () => _pickFile('id_back'),
                  ),
                ),
              ],
            ),

            const SizedBox(height: 32),

            // Driver License Section
            _buildSectionHeader(context.tr('verification_driver_license')),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: _buildUploadBox(
                    context.tr('verification_front_side'),
                    _licenseFrontName,
                    () => _pickFile('license_front'),
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: _buildUploadBox(
                    context.tr('verification_back_side'),
                    _licenseBackName,
                    () => _pickFile('license_back'),
                  ),
                ),
              ],
            ),

            if (_error != null) ...[
              const SizedBox(height: 20),
              Text(
                _error!,
                style: TextStyle(
                  color: colors.danger,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],

            const SizedBox(height: 48),

            // Submit Button
            ElevatedButton(
              onPressed: (_isUploading || _isSubmitting)
                  ? null
                  : _submitVerification,
              style: ElevatedButton.styleFrom(
                backgroundColor: colors.primaryAction,
                foregroundColor: Colors.white,
                minimumSize: const Size(double.infinity, 56),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                ),
                elevation: 4,
                shadowColor: colors.primaryAction.withOpacity(0.3),
              ),
              child: _isSubmitting
                  ? const SizedBox(
                      height: 20,
                      width: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                      ),
                    )
                  : Text(
                      context.tr('verification_docs_submit'),
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 16,
                      ),
                    ),
            ),
            const SizedBox(height: 40),
          ],
        ),
      ),
              ),
            ),
          ],
        ),
    );
  }

  Widget _buildSectionHeader(String title) {
    final colors = context.appColors;
    return Text(
      title,
      style: TextStyle(
        fontSize: 16,
        fontWeight: FontWeight.w800,
        color: colors.primaryText,
      ),
    );
  }

  Widget _buildUploadBox(String label, String? fileName, VoidCallback onTap) {
    final colors = context.appColors;
    return GestureDetector(
      onTap: (_isUploading || _isSubmitting) ? null : onTap,
      child: Container(
        height: 120,
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: fileName != null
                ? colors.primaryAction
                : colors.outline,
            width: fileName != null ? 2 : 1,
          ),
        ),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              fileName != null
                  ? Icons.check_circle_rounded
                  : Icons.add_a_photo_outlined,
              color: colors.accent,
              size: 28,
            ),
            const SizedBox(height: 8),
            Text(
              fileName ?? label,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w700,
                color: colors.accent,
              ),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
            ),
          ],
        ),
      ),
    );
  }
}
