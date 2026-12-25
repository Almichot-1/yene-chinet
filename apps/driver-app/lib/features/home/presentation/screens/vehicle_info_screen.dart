import 'dart:typed_data';

import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:file_picker/file_picker.dart';

import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/utils/image_compressor.dart';
import '../../../../core/network_error_mapper.dart';
import '../../data/driver_repository.dart';

class VehicleInfoScreen extends ConsumerStatefulWidget {
  const VehicleInfoScreen({super.key});

  @override
  ConsumerState<VehicleInfoScreen> createState() => _VehicleInfoScreenState();
}

class _VehicleInfoScreenState extends ConsumerState<VehicleInfoScreen> {
  String? _selectedTruckType;
  String? _selectedVehicleCategoryId;
  List<Map<String, dynamic>> _catalogVehicles = [];
  final _brandController = TextEditingController();
  String? _pickedTruckPhoto;
  String? _pickedInsuranceFile;
  String? _pickedLibreFile;
  /// Storage key of the uploaded truck photo (pre-signed upload).
  String? _truckPhotoUrl;
  /// Local preview bytes (the storage key is not a viewable URL).
  Uint8List? _truckPhotoPreview;
  String? _insuranceFileUrl;
  String? _ownershipFileUrl;

  final _modelController = TextEditingController();
  final _plateController = TextEditingController();
  final _yearController = TextEditingController();
  final _capacityKgController = TextEditingController();
  final _capacityM3Controller = TextEditingController();
  final _insuranceUrlController = TextEditingController();
  final _ownershipUrlController = TextEditingController();

  bool _isUploading = false;
  bool _isSaving = false;
  String? _insuranceError;
  String? _ownershipError;
  String? _truckPhotoError;
  String? _brandError;
  String? _modelError;
  String? _plateError;
  String? _yearError;
  String? _capacityKgError;
  String? _capacityM3Error;

  List<Map<String, dynamic>> get _truckTypes {
    if (_catalogVehicles.isNotEmpty) {
      return _catalogVehicles
          .map((v) => <String, dynamic>{
                'id': v['code']?.toString() ?? '',
                'vehicleCategoryId': v['id']?.toString(),
                'name': v['name']?.toString() ?? v['code']?.toString() ?? '',
                'capacity': '',
                'icon': Icons.local_shipping_rounded,
              })
          .toList();
    }
    return [
    {
      'id': 'PICKUP',
      'name': context.tr('vehicle_info_truck_pickup'),
      'capacity': context.tr('vehicle_info_truck_pickup_cap'),
      'icon': Icons.local_shipping_rounded,
    },
    {
      'id': 'MINI_TRUCK',
      'name': context.tr('vehicle_info_truck_mini'),
      'capacity': context.tr('vehicle_info_truck_mini_cap'),
      'icon': Icons.electric_rickshaw_rounded,
    },
    {
      'id': 'MEDIUM_TRUCK',
      'name': context.tr('vehicle_info_truck_medium'),
      'capacity': context.tr('vehicle_info_truck_medium_cap'),
      'icon': Icons.fire_truck_rounded,
    },
    {
      'id': 'HEAVY_TRUCK',
      'name': context.tr('vehicle_info_truck_heavy'),
      'capacity': context.tr('vehicle_info_truck_heavy_cap'),
      'icon': Icons.vignette_rounded,
    },
  ];

  }

  final List<String> _truckBrands = const [
    'Medium Truck',
    'Isuzu',
    'FSR',
    'FAW',
    'Howo',
    'Mitsubishi Fuso',
    'Hino',
    'Nissan Diesel',
    'Other',
  ];

  Future<void> _pickPhoto() async {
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
      return;
    }

    setState(() {
      _isUploading = true;
      _truckPhotoError = null;
    });

    try {
      final compressedBytes = await ImageCompressor.compressImage(bytes);
      final uploadedUrl = await _uploadToImgBB(
        fileName: file.name,
        bytes: compressedBytes,
      );
      if (!mounted) return;
      setState(() {
        _pickedTruckPhoto = file.name;
        _truckPhotoUrl = uploadedUrl;
        _truckPhotoPreview = Uint8List.fromList(compressedBytes);
        _isUploading = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('vehicle_info_photo_success'))),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isUploading = false;
        _truckPhotoError = context.tr('vehicle_info_err_photo_failed');
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('vehicle_info_err_upload')),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
    }
  }

  Future<void> _pickDocument({required bool isInsurance}) async {
    final FilePickerResult? result;
    try {
      result = await FilePicker.platform.pickFiles(
        type: FileType.custom,
        allowedExtensions: const ['jpg', 'jpeg', 'png'],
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
    final fileName = file.name;
    final bytes = file.bytes;


    if (bytes == null || bytes.isEmpty) {
      return;
    }

    setState(() {
      _isUploading = true;
      if (isInsurance) {
        _insuranceError = null;
      } else {
        _ownershipError = null;
      }
    });

    try {
      final compressedBytes = await ImageCompressor.compressImage(bytes);
      final uploadedUrl = await _uploadToImgBB(
        fileName: fileName,
        bytes: compressedBytes,
      );
      if (!mounted) return;
      setState(() {
        if (isInsurance) {
          _pickedInsuranceFile = fileName;
          _insuranceFileUrl = uploadedUrl;
          _insuranceUrlController.text = uploadedUrl;
        } else {
          _pickedLibreFile = fileName;
          _ownershipFileUrl = uploadedUrl;
          _ownershipUrlController.text = uploadedUrl;
        }
        _isUploading = false;
      });

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('vehicle_info_doc_success'))),
      );
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isUploading = false;
        if (isInsurance) {
          _insuranceError = context.tr('vehicle_info_err_doc_failed');
        } else {
          _ownershipError = context.tr('vehicle_info_err_doc_failed');
        }
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('vehicle_info_err_upload_doc')),
          backgroundColor: Theme.of(context).colorScheme.error,
        ),
      );
    }
  }

  Future<String> _uploadToImgBB({
    required String fileName,
    required List<int> bytes,
  }) async {
    final repository = ref.read(driverRepositoryProvider);
    return repository.uploadToImgBBFromBytes(
      fileName: fileName,
      bytes: bytes,
    );
  }

  Future<void> _saveVehicleInfo() async {
    if (_isUploading || _isSaving) {
      return;
    }

    final plateNumber = _plateController.text.trim();
    final model = _modelController.text.trim();
    final brand = _brandController.text.trim();
    final yearText = _yearController.text.trim();
    final capacityKgText = _capacityKgController.text.trim();
    final capacityM3Text = _capacityM3Controller.text.trim();

    final year = int.tryParse(yearText);
    final capacityKg = int.tryParse(capacityKgText);
    final capacityM3 = double.tryParse(capacityM3Text);

    final colors = context.appColors;

    setState(() {
      _brandError = null;
      _modelError = null;
      _plateError = null;
      _yearError = null;
      _capacityKgError = null;
      _capacityM3Error = null;
      _insuranceError = null;
      _ownershipError = null;
      _truckPhotoError = null;
    });

    bool hasLocalError = false;

    if (brand.isEmpty) {
      setState(() => _brandError = context.tr('vehicle_info_err_brand_req'));
      hasLocalError = true;
    }
    if (model.isEmpty) {
      setState(() => _modelError = context.tr('vehicle_info_err_model_req'));
      hasLocalError = true;
    }
    if (plateNumber.isEmpty) {
      setState(() => _plateError = context.tr('vehicle_info_err_plate_req'));
      hasLocalError = true;
    }
    if (yearText.isEmpty) {
      setState(() => _yearError = context.tr('vehicle_info_err_year_req'));
      hasLocalError = true;
    } else if (year == null) {
      setState(() => _yearError = context.tr('vehicle_info_err_year_invalid'));
      hasLocalError = true;
    } else if (year < DateTime.now().year - 20) {
      setState(() => _yearError = context.tr('vehicle_info_err_year_old'));
      hasLocalError = true;
    } else if (year > DateTime.now().year + 1) {
      setState(() => _yearError = context.tr('vehicle_info_err_year_large'));
      hasLocalError = true;
    }
    if (capacityKgText.isEmpty) {
      setState(() => _capacityKgError = context.tr('vehicle_info_err_cap_kg_req'));
      hasLocalError = true;
    } else if (capacityKg == null || capacityKg <= 0) {
      setState(() => _capacityKgError = context.tr('vehicle_info_err_cap_kg_invalid'));
      hasLocalError = true;
    }
    if (capacityM3Text.isEmpty) {
      setState(() => _capacityM3Error = context.tr('vehicle_info_err_cap_m3_req'));
      hasLocalError = true;
    } else if (capacityM3 == null || capacityM3 <= 0) {
      setState(() => _capacityM3Error = context.tr('vehicle_info_err_cap_m3_invalid'));
      hasLocalError = true;
    }

    if (_selectedTruckType == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('vehicle_info_err_type')),
          backgroundColor: colors.danger,
        ),
      );
      return;
    }

    if (hasLocalError) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('vehicle_info_err_form')),
          backgroundColor: colors.danger,
        ),
      );
      return;
    }

    final imageUrl = _truckPhotoUrl;
    final insuranceFileUrl = _insuranceUrlController.text.trim().isNotEmpty
        ? _insuranceUrlController.text.trim()
        : _insuranceFileUrl;
    final ownershipFileUrl = _ownershipUrlController.text.trim().isNotEmpty
        ? _ownershipUrlController.text.trim()
        : _ownershipFileUrl;

    if (imageUrl == null || imageUrl.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('vehicle_info_err_photo')),
          backgroundColor: colors.danger,
        ),
      );
      return;
    }

    if (insuranceFileUrl == null ||
        insuranceFileUrl.isEmpty ||
        ownershipFileUrl == null ||
        ownershipFileUrl.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(context.tr('vehicle_info_err_docs')),
          backgroundColor: colors.danger,
        ),
      );
      return;
    }

    setState(() {
      _isSaving = true;
    });

    try {
      final repository = ref.read(driverRepositoryProvider);
      final vehicleId = await repository.registerVehicle({
        'organizationId': null,
        'plateNumber': plateNumber,
        'imageUrl': imageUrl,
        'ownershipFileUrl': ownershipFileUrl,
        'insuranceFileUrl': insuranceFileUrl,
        'vehicleType': _selectedTruckType!,
        'vehicleCategoryId': _selectedVehicleCategoryId,
        'brand': brand,
        'model': model,
        'year': year,
        'capacityKg': capacityKg,
        'capacityM3': capacityM3,
        'currentDriverUserId': null,
      });

      if (!mounted) return;

      // Explicitly set this vehicle as the active vehicle
      try {
        await repository.updateDriver({'activeVehicleId': vehicleId});
      } catch (_) {
        // Non-fatal: backend auto-assigns this anyway, but belt-and-suspenders
      }

      // Go online so the driver is immediately matchable
      try {
        await repository.updateOnlineStatus(true);
      } catch (_) {
        // Non-fatal: driver can toggle online from home screen
      }

      if (!mounted) return;

      setState(() {
        _isSaving = false;
      });

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('vehicle_info_success')),
        ),
      );
      Navigator.pop(context, true);
    } on Exception catch (e) {
      if (!mounted) return;
      setState(() {
        _isSaving = false;
      });

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            NetworkErrorMapper.displayMessage(
              e,
              translate: (key) => context.tr(key),
            ),
          ),
          backgroundColor: colors.danger,
        ),
      );
    }
  }

  @override
  void initState() {
    super.initState();
    _loadCatalog();
  }

  Future<void> _loadCatalog() async {
    try {
      final repo = ref.read(driverRepositoryProvider);
      final catalog = await repo.getPricingCatalog();
      final vehicles = (catalog['vehicles'] as List?) ?? [];
      if (!mounted) return;
      setState(() {
        _catalogVehicles = vehicles
            .whereType<Map>()
            .map((e) => Map<String, dynamic>.from(e))
            .toList();
      });
    } catch (_) {}
  }

  @override
  void dispose() {
    _modelController.dispose();
    _plateController.dispose();
    _yearController.dispose();
    _capacityKgController.dispose();
    _capacityM3Controller.dispose();
    _insuranceUrlController.dispose();
    _ownershipUrlController.dispose();
    _brandController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          const BrandedHeader(
              child: PageHeader(titleKey: 'vehicle_info_header')),
          Expanded(
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                padding: const EdgeInsets.symmetric(horizontal: 24.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SizedBox(height: 16),
                    _buildSectionHeader(context.tr('vehicle_info_select_truck_type')),
            const SizedBox(height: 12),
            GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: 2,
                childAspectRatio: 2.2,
                crossAxisSpacing: 12,
                mainAxisSpacing: 12,
              ),
              itemCount: _truckTypes.length,
              itemBuilder: (context, index) {
                final truck = _truckTypes[index];
                final isSelected = _selectedTruckType == truck['id'];
                return GestureDetector(
                  onTap: () => setState(() {
                    _selectedTruckType = truck['id']?.toString();
                    _selectedVehicleCategoryId = truck['vehicleCategoryId']?.toString();
                  }),
                  child: Container(
                    decoration: BoxDecoration(
                      color: isSelected
                          ? colors.selectedSurface
                          : colors.surface,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: isSelected
                            ? colors.primaryAction
                            : colors.outline,
                        width: isSelected ? 2 : 1,
                      ),
                    ),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Icon(
                          truck['icon'],
                          color: colors.accent,
                          size: 24,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          truck['name'],
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                            color: colors.primaryText,
                          ),
                        ),
                        Text(
                          truck['capacity'],
                          style: TextStyle(
                            fontSize: 10,
                            color: colors.secondaryText,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              },
            ),

            const SizedBox(height: 32),
            _buildSectionHeader(context.tr('vehicle_info_vehicle_details')),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(child: _buildBrandDropdown()),
                const SizedBox(width: 16),
                Expanded(
                  child: _buildTextField(
                    context.tr('vehicle_info_truck_model'),
                    _modelController,
                    context.tr('vehicle_info_truck_model_hint'),
                    errorText: _modelError,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            _buildTextField(
              context.tr('vehicle_info_plate_number'),
              _plateController,
              context.tr('vehicle_info_plate_number_hint'),
              errorText: _plateError,
            ),
            const SizedBox(height: 16),
            _buildTextField(
              context.tr('vehicle_info_year'),
              _yearController,
              context.tr('vehicle_info_year_hint'),
              errorText: _yearError,
            ),
            const SizedBox(height: 16),
            Row(
              children: [
                Expanded(
                  child: _buildTextField(
                    context.tr('vehicle_info_capacity_kg'),
                    _capacityKgController,
                    context.tr('vehicle_info_capacity_kg_hint'),
                    keyboardType: TextInputType.number,
                    errorText: _capacityKgError,
                  ),
                ),
                const SizedBox(width: 16),
                Expanded(
                  child: _buildTextField(
                    context.tr('vehicle_info_capacity_m3'),
                    _capacityM3Controller,
                    context.tr('vehicle_info_capacity_m3_hint'),
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    errorText: _capacityM3Error,
                  ),
                ),
              ],
            ),

            const SizedBox(height: 16),
            _buildSectionHeader(context.tr('vehicle_info_insurance')),

            const SizedBox(height: 12),
            GestureDetector(
              onTap: () => _pickDocument(isInsurance: true),
              child: Container(
                height: 80,
                decoration: BoxDecoration(
                  color: colors.surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: _pickedInsuranceFile != null
                        ? colors.primaryAction
                        : (_insuranceError != null ? colors.danger : colors.outline),
                    width: (_pickedInsuranceFile != null || _insuranceError != null) ? 2 : 1,
                  ),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Row(
                    children: [
                      Icon(
                        _pickedInsuranceFile != null
                            ? Icons.verified_rounded
                            : Icons.file_upload_outlined,
                        color: _insuranceError != null ? colors.danger : colors.accent,
                        size: 32,
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Text(
                          _pickedInsuranceFile ?? context.tr('vehicle_info_upload_insurance'),
                          textAlign: TextAlign.left,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: _pickedInsuranceFile != null
                                ? colors.primaryAction
                                : colors.secondaryText,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            if (_insuranceError != null) ...[
              const SizedBox(height: 8),
              Text(
                _insuranceError!,
                style: TextStyle(
                  color: colors.danger,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],

            const SizedBox(height: 16),
            _buildSectionHeader(context.tr('vehicle_info_ownership_file')),
            const SizedBox(height: 12),
            GestureDetector(
              onTap: () => _pickDocument(isInsurance: false),
              child: Container(
                height: 80,
                decoration: BoxDecoration(
                  color: colors.surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: _pickedLibreFile != null
                        ? colors.primaryAction
                        : (_ownershipError != null ? colors.danger : colors.outline),
                    width: (_pickedLibreFile != null || _ownershipError != null) ? 2 : 1,
                  ),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16),
                  child: Row(
                    children: [
                      Icon(
                        _pickedLibreFile != null
                            ? Icons.description_rounded
                            : Icons.upload_file_rounded,
                        color: _ownershipError != null ? colors.danger : colors.accent,
                        size: 32,
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Text(
                          _pickedLibreFile ?? context.tr('vehicle_info_upload_ownership'),
                          textAlign: TextAlign.left,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: _pickedLibreFile != null
                                ? colors.primaryAction
                                : colors.secondaryText,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            if (_ownershipError != null) ...[
              const SizedBox(height: 8),
              Text(
                _ownershipError!,
                style: TextStyle(
                  color: colors.danger,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],

            const SizedBox(height: 32),
            _buildSectionHeader(context.tr('vehicle_info_upload_photo_header')),
            const SizedBox(height: 12),
            GestureDetector(
              onTap: _pickPhoto,
              child: Container(
                height: 140,
                decoration: BoxDecoration(
                  color: colors.surface,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: _truckPhotoUrl != null
                        ? colors.primaryAction
                        : (_truckPhotoError != null ? colors.danger : colors.outline),
                    width: (_truckPhotoUrl != null || _truckPhotoError != null) ? 2 : 1,
                  ),
                ),
                child: _truckPhotoUrl != null
                    ? ClipRRect(
                        borderRadius: BorderRadius.circular(14),
                        child: _truckPhotoPreview != null
                            ? Image.memory(
                                _truckPhotoPreview!,
                                fit: BoxFit.cover,
                                width: double.infinity,
                              )
                            : Image.network(
                          _truckPhotoUrl!,
                          fit: BoxFit.cover,
                          width: double.infinity,
                          errorBuilder: (context, error, stackTrace) =>
                              const Center(child: Icon(Icons.broken_image)),
                        ),
                      )
                    : Center(
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Icon(
                              _pickedTruckPhoto != null
                                  ? Icons.check_circle_rounded
                                  : Icons.add_a_photo_outlined,
                              color: _truckPhotoError != null ? colors.danger : colors.accent,
                              size: 32,
                            ),
                            const SizedBox(height: 8),
                            Text(
                              _pickedTruckPhoto ??
                                  context.tr('vehicle_info_upload_photo'),
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: _pickedTruckPhoto != null
                                    ? colors.primaryAction
                                    : colors.secondaryText,
                              ),
                            ),
                          ],
                        ),
                      ),
              ),
            ),
            if (_truckPhotoError != null) ...[
              const SizedBox(height: 8),
              Text(
                _truckPhotoError!,
                style: TextStyle(
                  color: colors.danger,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],

            const SizedBox(height: 40),
            ElevatedButton(
              onPressed: (_isUploading || _isSaving) ? null : _saveVehicleInfo,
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
              child: _isSaving
                  ? const SizedBox(
                      height: 20,
                      width: 20,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        valueColor: AlwaysStoppedAnimation<Color>(Colors.white),
                      ),
                    )
                  : Text(
                      context.tr('vehicle_info_save'),
                      style: TextStyle(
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

  Widget _buildTextField(
    String label,
    TextEditingController controller,
    String hint, {
    TextInputType keyboardType = TextInputType.text,
    String? errorText,
  }) {
    final colors = context.appColors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w700,
            color: errorText != null ? colors.danger : colors.secondaryText,
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: controller,
          keyboardType: keyboardType,
          style: TextStyle(color: colors.primaryText),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: TextStyle(color: colors.secondaryText.withOpacity(0.5), fontSize: 14),
            filled: true,
            fillColor: colors.surface,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 16,
            ),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: BorderSide(
                color: errorText != null ? colors.danger : colors.outline,
                width: errorText != null ? 2.0 : 1.0,
              ),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: BorderSide(
                color: errorText != null ? colors.danger : colors.outline,
                width: errorText != null ? 2.0 : 1.0,
              ),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: BorderSide(
                color: errorText != null ? colors.danger : colors.primaryAction,
                width: 2.0,
              ),
            ),
          ),
        ),
        if (errorText != null) ...[
          const SizedBox(height: 6),
          Text(
            errorText,
            style: TextStyle(
              color: colors.danger,
              fontSize: 11,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildBrandDropdown() {
    final colors = context.appColors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          context.tr('vehicle_info_truck_brand'),
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w700,
            color: _brandError != null ? colors.danger : colors.secondaryText,
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _brandController,
          style: TextStyle(color: colors.primaryText),
          decoration: InputDecoration(
            hintText: context.tr('vehicle_info_brand_hint'),
            hintStyle: TextStyle(color: colors.secondaryText.withOpacity(0.5), fontSize: 14),
            filled: true,
            fillColor: colors.surface,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 16,
            ),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: BorderSide(
                color: _brandError != null ? colors.danger : colors.outline,
                width: _brandError != null ? 2.0 : 1.0,
              ),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: BorderSide(
                color: _brandError != null ? colors.danger : colors.outline,
                width: _brandError != null ? 2.0 : 1.0,
              ),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(12),
              borderSide: BorderSide(
                color: _brandError != null ? colors.danger : colors.primaryAction,
                width: 2.0,
              ),
            ),
            suffixIcon: IconButton(
              icon: const Icon(Icons.arrow_drop_down),
              color: colors.accent,
              onPressed: () async {
                final selected = await showModalBottomSheet<String>(
                  context: context,
                  backgroundColor: colors.surface,
                  builder: (ctx) => ListView.separated(
                    padding: const EdgeInsets.all(12),
                    itemBuilder: (c, i) => ListTile(
                      title: Text(
                        _truckBrands[i],
                        style: TextStyle(color: colors.primaryText),
                      ),
                      onTap: () => Navigator.of(c).pop(_truckBrands[i]),
                    ),
                    separatorBuilder: (c, i) => Divider(color: colors.outline),
                    itemCount: _truckBrands.length,
                  ),
                );
                if (selected != null) {
                  setState(() {
                    _brandController.text = selected;
                  });
                }
              },
            ),
          ),
          onChanged: (v) => _brandController.text = v,
        ),
        if (_brandError != null) ...[
          const SizedBox(height: 6),
          Text(
            _brandError!,
            style: TextStyle(
              color: colors.danger,
              fontSize: 11,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ],
    );
  }
}
