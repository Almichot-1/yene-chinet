
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';
import 'package:latlong2/latlong.dart';

import '../../../../core/config.dart';
import '../../../../core/image_media_type.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/network_error_mapper.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/retry_snackbar.dart';
import 'shipment_location_picker_screen.dart';
import 'truck_preview_screen.dart';
import 'truck_type.dart';
import '../../models/pricing.dart';
import '../../models/shipment_flow_step.dart';
import '../widgets/shipment_stepper.dart';
import '../../providers/shipment_provider.dart';
import '../../data/shipment_repository.dart';
import '../../../auth/providers/auth_provider.dart';

extension _FirstWhereOrNullExtension<E> on Iterable<E> {
  E? firstWhereOrNull(bool Function(E element) test) {
    for (final element in this) {
      if (test(element)) return element;
    }
    return null;
  }
}

class _SelectableMaterial {
  final String id;
  final String displayName;
  final MaterialCategoryModel model;

  const _SelectableMaterial({
    required this.id,
    required this.displayName,
    required this.model,
  });
}

class _CargoItemDraft {
  String? parentCategoryId;
  String? subcategoryId;
  String? unitId;
  final TextEditingController quantityController;

  _CargoItemDraft({
    this.parentCategoryId,
    this.subcategoryId,
    this.unitId,
    String initialQuantity = '1',
  }) : quantityController = TextEditingController(text: initialQuantity);

  String? get materialCategoryId => subcategoryId ?? parentCategoryId;

  void dispose() {
    quantityController.dispose();
  }
}

enum _PickupCalendarType { ethiopian, gregorian }

enum _ExpandedSection {
  cargoDetails,
  additionalDetails,
  pickup,
  destination,
  none,
}

class CargoRequestScreen extends ConsumerStatefulWidget {
  const CargoRequestScreen({super.key});

  @override
  ConsumerState<CargoRequestScreen> createState() => _CargoRequestScreenState();
}

class _CargoRequestScreenState extends ConsumerState<CargoRequestScreen> {
  final TextEditingController _cargoTypeController = TextEditingController();
  final TextEditingController _cargoDescriptionController =
      TextEditingController();
  final TextEditingController _weightKgController = TextEditingController();
  final TextEditingController _volumeM3Controller = TextEditingController();
  final TextEditingController _truckTypeController = TextEditingController();
  final TextEditingController _pickupScheduleController =
      TextEditingController();

  final _pickup = _LocationGroupControllers();
  final _destination = _LocationGroupControllers();
  final List<_CargoPhotoItem> _cargoPhotos = [];

  bool _fragile = false;
  bool _requiresLiftgate = false;
  bool _shipNow = true;
  bool _isSubmitting = false;
  bool _showValidationErrors = false;
  bool _showNearScheduleWarning = false;
  _ExpandedSection _expandedSection = _ExpandedSection.cargoDetails;
  _PickupCalendarType _pickupCalendarType = _PickupCalendarType.ethiopian;
  String _deliveryUrgency = 'urgent';
  DateTime? _pickupSchedule;
  TruckType? _selectedTruckType;
  String? _selectedVehicleCategoryCode;
  List<Map<String, dynamic>> _catalogVehicles = [];
  List<MaterialCategoryModel> _catalogMaterials = [];
  List<UnitModel> _catalogUnits = [];
  bool _isLoadingCatalog = true;
  final List<_CargoItemDraft> _cargoItems = [];
  double _weightKgValue = 0.0;
  double _volumeM3Value = 0.0;
  String _weightUnit = 'kg'; // 'kg' or 'tons'

  final List<TruckType> _truckTypes = const [
    TruckType(
      id: 'pickup',
      value: 'PICKUP',
      title: 'Pickup',
      titleKey: 'truck.type.pickup.title',
      subtitle: 'Up to 1.5 Tons',
      subtitleKey: 'truck.type.pickup.subtitle',
      imagePath: 'assets/images/truck_pickup.png',
      icon: Icons.local_shipping_rounded,
    ),
    TruckType(
      id: 'mini',
      value: 'MINI_TRUCK',
      title: 'Mini Truck',
      titleKey: 'truck.type.mini.title',
      subtitle: 'Up to 3.5 Tons',
      subtitleKey: 'truck.type.mini.subtitle',
      imagePath: 'assets/images/truck_mini.png',
      icon: Icons.electric_rickshaw_rounded,
    ),
    TruckType(
      id: 'medium',
      value: 'MEDIUM_TRUCK',
      title: 'Medium Truck',
      titleKey: 'truck.type.medium.title',
      subtitle: 'Up to 10 Tons',
      subtitleKey: 'truck.type.medium.subtitle',
      imagePath: 'assets/images/truck_medium.png',
      icon: Icons.fire_truck_rounded,
    ),
    TruckType(
      id: 'heavy',
      value: 'HEAVY_TRUCK',
      title: 'Heavy Truck',
      titleKey: 'truck.type.heavy.title',
      subtitle: '10+ Tons',
      subtitleKey: 'truck.type.heavy.subtitle',
      imagePath: 'assets/images/truck_heavy.png',
      icon: Icons.local_shipping,
      minimumVolumeM3: 12,
    ),
  ];

  List<TruckType> get _availableTruckTypes {
    if (_catalogVehicles.isEmpty) return _truckTypes;

    return _catalogVehicles.map((v) {
      final code = (v['code'] ?? '').toString().toUpperCase();
      final name = (v['name'] ?? code).toString();
      final defaultWeight = (v['defaultWeightKg'] as num?)?.toDouble();
      final minimumVolumeM3 = (v['minimumVolumeM3'] as num?)?.toDouble();
      final minimumVolumeEnforcement =
          (v['minimumVolumeEnforcement'] ?? 'BLOCK').toString().toUpperCase();
      final subtitle = defaultWeight != null
          ? 'Up to ${(defaultWeight / 1000).toStringAsFixed(defaultWeight % 1000 == 0 ? 0 : 1)} Tons'
          : 'Standard Capacity';

      IconData icon;
      String image;
      String id;
      if (code.contains('PICKUP')) {
        icon = Icons.local_shipping_rounded;
        image = 'assets/images/truck_pickup.png';
        id = 'pickup';
      } else if (code.contains('VAN') || code.contains('MINI')) {
        icon = Icons.electric_rickshaw_rounded;
        image = 'assets/images/truck_mini.png';
        id = 'mini';
      } else if (code.contains('ISUZU') || code.contains('MEDIUM')) {
        icon = Icons.fire_truck_rounded;
        image = 'assets/images/truck_medium.png';
        id = 'medium';
      } else if (code.contains('SINO') || code.contains('HEAVY')) {
        icon = Icons.local_shipping;
        image = 'assets/images/truck_heavy.png';
        id = 'heavy';
      } else {
        icon = Icons.rv_hookup_rounded;
        image = 'assets/images/truck_heavy.png';
        id = code.toLowerCase();
      }

      return TruckType(
        id: id,
        value: code,
        title: name,
        titleKey: '',
        subtitle: subtitle,
        subtitleKey: '',
        imagePath: image,
        icon: icon,
        minimumVolumeM3: minimumVolumeM3,
        minimumVolumeEnforcement: minimumVolumeEnforcement,
      );
    }).toList();
  }

  List<_SelectableMaterial> _flattenMaterials(
    List<MaterialCategoryModel> categories,
  ) {
    final list = <_SelectableMaterial>[];
    for (final cat in categories) {
      if (cat.children.isEmpty) {
        list.add(
          _SelectableMaterial(id: cat.id, displayName: cat.name, model: cat),
        );
      } else {
        for (final child in cat.children) {
          list.add(
            _SelectableMaterial(
              id: child.id,
              displayName: '${cat.name} • ${child.name}',
              model: child,
            ),
          );
        }
      }
    }
    return list;
  }

  void _initItemDefaults(_CargoItemDraft item) {
    if (_catalogMaterials.isEmpty) return;
    if (item.parentCategoryId == null) {
      item.parentCategoryId = _catalogMaterials.first.id;
    }
    final parent =
        _catalogMaterials.firstWhereOrNull(
          (c) => c.id == item.parentCategoryId,
        ) ??
        _catalogMaterials.first;
    if (parent.children.isNotEmpty) {
      if (item.subcategoryId == null ||
          !parent.children.any((c) => c.id == item.subcategoryId)) {
        item.subcategoryId = parent.children.first.id;
      }
      final child =
          parent.children.firstWhereOrNull((c) => c.id == item.subcategoryId) ??
          parent.children.first;
      if (child.units.isNotEmpty) {
        final def =
            child.units.firstWhereOrNull((u) => u.isDefault) ??
            child.units.first;
        item.unitId = def.unitId;
      } else if (parent.units.isNotEmpty) {
        item.unitId = parent.units.first.unitId;
      } else if (_catalogUnits.isNotEmpty) {
        item.unitId = _catalogUnits.first.id;
      }
    } else {
      item.subcategoryId = parent.id;
      if (parent.units.isNotEmpty) {
        final def =
            parent.units.firstWhereOrNull((u) => u.isDefault) ??
            parent.units.first;
        item.unitId = def.unitId;
      } else if (_catalogUnits.isNotEmpty) {
        item.unitId = _catalogUnits.first.id;
      }
    }
  }

  void _recalculateTotalsFromItems() {
    double totalWeightKg = 0.0;
    double totalVolumeM3 = 0.0;
    final names = <String>[];
    final flatMaterials = _flattenMaterials(_catalogMaterials);

    for (final item in _cargoItems) {
      final qty = double.tryParse(item.quantityController.text.trim()) ?? 0.0;
      if (qty <= 0) continue;

      final targetId = item.subcategoryId ?? item.parentCategoryId;
      final mat = flatMaterials.firstWhereOrNull((m) => m.id == targetId);
      if (mat != null) {
        names.add(mat.displayName);
        MaterialUnitLinkModel? link = mat.model.units.firstWhereOrNull(
          (u) => u.unitId == item.unitId,
        );
        if (link == null && mat.model.parentId != null) {
          final parent = _catalogMaterials.firstWhereOrNull(
            (p) => p.id == mat.model.parentId,
          );
          link = parent?.units.firstWhereOrNull((u) => u.unitId == item.unitId);
        }
        if (link != null) {
          totalWeightKg += qty * link.kgPerUnit;
          totalVolumeM3 += qty * link.m3PerUnit;
        }
      }
    }

    setState(() {
      _weightKgValue = totalWeightKg;
      _volumeM3Value = totalVolumeM3;
      if (totalWeightKg > 0) {
        _weightKgController.text = _weightUnit == 'kg'
            ? _weightKgValue.toStringAsFixed(_weightKgValue % 1 == 0 ? 0 : 2)
            : (_weightKgValue / 1000).toStringAsFixed(2);
      }
      if (totalVolumeM3 > 0) {
        _volumeM3Controller.text = totalVolumeM3.toStringAsFixed(2);
      }
      if (names.isNotEmpty) {
        _cargoTypeController.text = names.join(', ');
      }
    });
  }

  String _formatVolumeM3(double value) =>
      value.toStringAsFixed(value % 1 == 0 ? 0 : 2);

  String _minimumVolumeMessage(TruckType truck, {required bool blocked}) {
    final minimum = truck.minimumVolumeM3;
    if (minimum == null) return '';
    return context
        .tr(
          blocked
              ? 'cargo.request.minimumVolumeBlocked'
              : 'cargo.request.minimumVolumeWarning',
        )
        .replaceAll('{vehicle}', _localizedTruckTitle(truck))
        .replaceAll('{volume}', _formatVolumeM3(minimum))
        .replaceAll('{current}', _formatVolumeM3(_volumeM3Value));
  }

  String? _selectedMinimumBlockMessage() {
    final truck = _selectedTruckType;
    if (truck == null ||
        !blocksBelowMinimumVolume(
          _volumeM3Value,
          truck.minimumVolumeM3,
          truck.minimumVolumeEnforcement,
        )) {
      return null;
    }
    return _minimumVolumeMessage(truck, blocked: true);
  }

  String? _selectedMinimumWarningMessage() {
    final truck = _selectedTruckType;
    if (truck == null ||
        !warnsBelowMinimumVolume(
          _volumeM3Value,
          truck.minimumVolumeM3,
          truck.minimumVolumeEnforcement,
        )) {
      return null;
    }
    return _minimumVolumeMessage(truck, blocked: false);
  }

  @override
  void initState() {
    super.initState();
    _cargoItems.add(_CargoItemDraft());

    // Synchronously check if pricing catalog is already cached in memory
    final cached = ref.read(pricingCatalogProvider).asData?.value;
    if (cached != null) {
      _applyCatalog(cached);
      _isLoadingCatalog = false;
    } else {
      _isLoadingCatalog = true;
      _loadCatalog();
    }
  }

  void _applyCatalog(CachedPricingCatalog cached) {
    _catalogVehicles = cached.vehicles;
    _catalogMaterials = cached.catalog.materials;
    _catalogUnits = cached.catalog.units;

    if (_catalogMaterials.isNotEmpty) {
      for (final item in _cargoItems) {
        _initItemDefaults(item);
      }
      _recalculateTotalsFromItems();
    }
  }

  Future<void> _loadCatalog() async {
    try {
      final cached = await ref.read(pricingCatalogProvider.future);
      if (!mounted) return;
      setState(() {
        _applyCatalog(cached);
        _isLoadingCatalog = false;
      });
    } catch (_) {
      if (mounted) {
        setState(() {
          _isLoadingCatalog = false;
        });
      }
    }
  }

  @override
  void dispose() {
    for (final item in _cargoItems) {
      item.dispose();
    }
    _cargoTypeController.dispose();
    _cargoDescriptionController.dispose();
    _weightKgController.dispose();
    _volumeM3Controller.dispose();
    _truckTypeController.dispose();
    _pickupScheduleController.dispose();
    for (final item in _cargoPhotos) {
      item.dispose();
    }
    _pickup.dispose();
    _destination.dispose();
    super.dispose();
  }

  Future<void> _pickPickupSchedule() async {
    final now = DateTime.now();
    final pickedDate = _pickupCalendarType == _PickupCalendarType.ethiopian
        ? await _showEthiopianDatePicker(initialDate: _pickupSchedule ?? now)
        : await _showGregorianDatePicker(initialDate: _pickupSchedule ?? now);
    if (pickedDate == null || !mounted) {
      return;
    }

    final maxDate = now.add(const Duration(days: 3));
    if (pickedDate.isAfter(maxDate)) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Text('You can only schedule up to 3 days in advance'),
        ),
      );
      return;
    }

    final pickedTime = _pickupCalendarType == _PickupCalendarType.ethiopian
        ? await _showHabeshaTimePicker(initialDateTime: _pickupSchedule ?? now)
        : await _showPickupTimePicker(initialDateTime: _pickupSchedule ?? now);
    if (pickedTime == null || !mounted) {
      return;
    }

    final scheduled = DateTime(
      pickedDate.year,
      pickedDate.month,
      pickedDate.day,
      pickedTime.hour,
      pickedTime.minute,
    );
    if (scheduled.isBefore(
      DateTime.now().subtract(const Duration(seconds: 1)),
    )) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('cargo.request.pastTimeError'))),
      );
      return;
    }

    setState(() {
      _pickupSchedule = scheduled;
      _pickupScheduleController.text = _formatPickupSchedule(_pickupSchedule!);
      final hoursUntil = _pickupSchedule!.difference(DateTime.now()).inHours;
      _showNearScheduleWarning = hoursUntil < 3;
    });
  }

  Future<DateTime?> _showGregorianDatePicker({required DateTime initialDate}) {
    final now = DateTime.now();
    return showDatePicker(
      context: context,
      initialDate: initialDate,
      firstDate: now,
      lastDate: now.add(const Duration(days: 3)),
      builder: (context, child) {
        final isDark = Theme.of(context).brightness == Brightness.dark;
        if (!isDark) return child!;

        final appColors = context.appColors;
        return Theme(
          data: Theme.of(context).copyWith(
            colorScheme: Theme.of(context).colorScheme.copyWith(
              primary: appColors.accent, // Orange indicator
              onPrimary: appColors.primaryText, // Text inside indicator
              onSurface: appColors.primaryText, // Calendar numbers
              onSurfaceVariant: appColors.primaryText, // Year/Month header
            ),
            textButtonTheme: TextButtonThemeData(
              style: TextButton.styleFrom(
                foregroundColor: appColors.primaryText, // Cancel/OK buttons
              ),
            ),
          ),
          child: child!,
        );
      },
    );
  }

  Future<TimeOfDay?> _showPickupTimePicker({
    required DateTime initialDateTime,
  }) {
    return showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(initialDateTime),
      builder: (context, child) {
        final isDark = Theme.of(context).brightness == Brightness.dark;
        if (!isDark) return child!;

        final appColors = context.appColors;
        return Theme(
          data: Theme.of(context).copyWith(
            colorScheme: Theme.of(context).colorScheme.copyWith(
              primary: appColors.accent,
              onPrimary: appColors.primaryText,
              onSurface: appColors.primaryText,
              onSurfaceVariant: appColors.primaryText,
            ),
            textButtonTheme: TextButtonThemeData(
              style: TextButton.styleFrom(
                foregroundColor: appColors.primaryText,
              ),
            ),
          ),
          child: child!,
        );
      },
    );
  }

  int _habeshaToStandardHour(int habeshaHour, bool isDay) {
    return (habeshaHour + 6 + (isDay ? 0 : 12)) % 24;
  }

  String _formatStandardPreview(int habeshaHour, int minute, bool isDay) {
    final stdHour = _habeshaToStandardHour(habeshaHour, isDay);
    final period = stdHour >= 12 ? 'PM' : 'AM';
    final displayHour = stdHour > 12
        ? stdHour - 12
        : (stdHour == 0 ? 12 : stdHour);
    return '${displayHour}:${minute.toString().padLeft(2, '0')} $period';
  }

  Future<TimeOfDay?> _showHabeshaTimePicker({DateTime? initialDateTime}) {
    if (!mounted) return Future.value(null);
    final appColors = context.appColors;

    int selectedHour;
    int selectedMinute;
    bool isDay;

    if (initialDateTime != null) {
      final raw = (initialDateTime.hour + 6) % 12;
      selectedHour = raw == 0 ? 12 : raw;
      isDay = initialDateTime.hour > 6 && initialDateTime.hour <= 18;
      selectedMinute = (initialDateTime.minute ~/ 5) * 5;
    } else {
      selectedHour = 6;
      selectedMinute = 0;
      isDay = true;
    }

    return showDialog<TimeOfDay>(
      context: context,
      builder: (context) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            return AlertDialog(
              title: Row(
                children: [
                  Text(
                    context.tr('habesha.time.picker.title'),
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: appColors.primaryText,
                    ),
                  ),
                  const Spacer(),
                  Text(
                    _formatStandardPreview(selectedHour, selectedMinute, isDay),
                    style: TextStyle(
                      fontSize: 12,
                      color: appColors.secondaryText,
                    ),
                  ),
                ],
              ),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const SizedBox(height: 8),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Column(
                        children: [
                          IconButton(
                            icon: const Icon(Icons.keyboard_arrow_up),
                            onPressed: () => setDialogState(() {
                              selectedHour = selectedHour == 12
                                  ? 1
                                  : selectedHour + 1;
                            }),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 20,
                              vertical: 8,
                            ),
                            decoration: BoxDecoration(
                              color: appColors.surfaceVariant,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Text(
                              selectedHour.toString(),
                              style: TextStyle(
                                fontSize: 32,
                                fontWeight: FontWeight.w800,
                                color: appColors.primaryText,
                                fontFamily: 'monospace',
                              ),
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.keyboard_arrow_down),
                            onPressed: () => setDialogState(() {
                              selectedHour = selectedHour == 1
                                  ? 12
                                  : selectedHour - 1;
                            }),
                          ),
                        ],
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 8),
                        child: Text(
                          ':',
                          style: TextStyle(
                            fontSize: 32,
                            fontWeight: FontWeight.w800,
                            color: appColors.primaryText,
                          ),
                        ),
                      ),
                      Column(
                        children: [
                          IconButton(
                            icon: const Icon(Icons.keyboard_arrow_up),
                            onPressed: () => setDialogState(() {
                              selectedMinute = (selectedMinute + 5) % 60;
                            }),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 20,
                              vertical: 8,
                            ),
                            decoration: BoxDecoration(
                              color: appColors.surfaceVariant,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Text(
                              selectedMinute.toString().padLeft(2, '0'),
                              style: TextStyle(
                                fontSize: 32,
                                fontWeight: FontWeight.w800,
                                color: appColors.primaryText,
                                fontFamily: 'monospace',
                              ),
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.keyboard_arrow_down),
                            onPressed: () => setDialogState(() {
                              selectedMinute = (selectedMinute - 5 + 60) % 60;
                            }),
                          ),
                        ],
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),
                  SegmentedButton<bool>(
                    segments: [
                      ButtonSegment(
                        value: true,
                        label: Text(context.tr('habesha.time.day')),
                      ),
                      ButtonSegment(
                        value: false,
                        label: Text(context.tr('habesha.time.night')),
                      ),
                    ],
                    selected: {isDay},
                    onSelectionChanged: (value) {
                      setDialogState(() => isDay = value.first);
                    },
                    style: SegmentedButton.styleFrom(
                      selectedBackgroundColor: isDay
                          ? Colors.orange.withValues(alpha: 0.2)
                          : Colors.indigo.withValues(alpha: 0.2),
                      selectedForegroundColor: appColors.primaryText,
                    ),
                  ),
                ],
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(context),
                  child: Text(
                    context.tr('common.cancel'),
                    style: TextStyle(color: appColors.secondaryText),
                  ),
                ),
                TextButton(
                  onPressed: () {
                    final stdHour = _habeshaToStandardHour(selectedHour, isDay);
                    Navigator.pop(
                      context,
                      TimeOfDay(hour: stdHour, minute: selectedMinute),
                    );
                  },
                  child: Text(
                    context.tr('common.select'),
                    style: TextStyle(
                      color: appColors.accent,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            );
          },
        );
      },
    );
  }

  void _setPickupCalendarType(_PickupCalendarType type) {
    setState(() {
      _pickupCalendarType = type;
      if (_pickupSchedule != null) {
        _pickupScheduleController.text = _formatPickupSchedule(
          _pickupSchedule!,
        );
      }
    });
  }

  Future<DateTime?> _showEthiopianDatePicker({
    required DateTime initialDate,
  }) async {
    final appColors = context.appColors;
    final initialEthiopian = _gregorianToEthiopian(initialDate);

    return showDialog<DateTime>(
      context: context,
      builder: (dialogContext) {
        int selectedYear = initialEthiopian.year;
        int selectedMonth = initialEthiopian.month;
        int selectedDay = initialEthiopian.day;

        return StatefulBuilder(
          builder: (context, setDialogState) {
            final availableDays = _daysInEthiopianMonth(
              selectedYear,
              selectedMonth,
            );
            if (selectedDay > availableDays) {
              selectedDay = availableDays;
            }

            final yearOptions = <int>{
              initialEthiopian.year,
              initialEthiopian.year + 1,
            }.toList()..sort();

            return AlertDialog(
              backgroundColor: Theme.of(context).colorScheme.surface,
              title: Text(
                context.tr('cargo.request.selectEthiopianDate'),
                style: TextStyle(color: appColors.primaryText),
              ),
              content: SizedBox(
                width: double.maxFinite,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: DropdownButtonFormField<int>(
                            isExpanded: true,
                            initialValue: selectedMonth,
                            dropdownColor: appColors.surface,
                            style: TextStyle(
                              color: appColors.primaryText,
                              fontSize: 16,
                            ),
                            decoration: InputDecoration(
                              labelText: context.tr('cargo.request.month'),
                              labelStyle: TextStyle(
                                color: appColors.secondaryText,
                              ),
                            ),
                            items: List.generate(13, (index) {
                              final monthNumber = index + 1;
                              return DropdownMenuItem(
                                value: monthNumber,
                                child: Text(_ethiopianMonthLabel(monthNumber)),
                              );
                            }),
                            onChanged: (value) {
                              if (value == null) return;
                              setDialogState(() {
                                selectedMonth = value;
                                final maxDay = _daysInEthiopianMonth(
                                  selectedYear,
                                  selectedMonth,
                                );
                                if (selectedDay > maxDay) {
                                  selectedDay = maxDay;
                                }
                              });
                            },
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: DropdownButtonFormField<int>(
                            isExpanded: true,
                            initialValue: selectedDay,
                            dropdownColor: appColors.surface,
                            style: TextStyle(
                              color: appColors.primaryText,
                              fontSize: 16,
                            ),
                            decoration: InputDecoration(
                              labelText: context.tr('cargo.request.day'),
                              labelStyle: TextStyle(
                                color: appColors.secondaryText,
                              ),
                            ),
                            items: List.generate(availableDays, (index) {
                              final day = index + 1;
                              return DropdownMenuItem(
                                value: day,
                                child: Text(day.toString()),
                              );
                            }),
                            onChanged: (value) {
                              if (value == null) return;
                              setDialogState(() {
                                selectedDay = value;
                              });
                            },
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<int>(
                      isExpanded: true,
                      initialValue: selectedYear,
                      dropdownColor: appColors.surface,
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 16,
                      ),
                      decoration: InputDecoration(
                        labelText: context.tr('cargo.request.year'),
                        labelStyle: TextStyle(color: appColors.secondaryText),
                      ),
                      items: yearOptions
                          .map(
                            (year) => DropdownMenuItem(
                              value: year,
                              child: Text(year.toString()),
                            ),
                          )
                          .toList(),
                      onChanged: (value) {
                        if (value == null) return;
                        setDialogState(() {
                          selectedYear = value;
                          final maxDay = _daysInEthiopianMonth(
                            selectedYear,
                            selectedMonth,
                          );
                          if (selectedDay > maxDay) {
                            selectedDay = maxDay;
                          }
                        });
                      },
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.of(dialogContext).pop(),
                  child: Text(context.tr('common.cancel')),
                ),
                ElevatedButton(
                  onPressed: () {
                    Navigator.of(dialogContext).pop(
                      _ethiopianToGregorian(
                        year: selectedYear,
                        month: selectedMonth,
                        day: selectedDay,
                      ),
                    );
                  },
                  child: Text(context.tr('common.ok')),
                ),
              ],
            );
          },
        );
      },
    );
  }

  Future<void> _pickLocation(
    _LocationGroupControllers controllers,
    String title,
  ) async {
    final currentLatitude = double.tryParse(controllers.latitude.text.trim());
    final currentLongitude = double.tryParse(controllers.longitude.text.trim());
    final initialPoint = currentLatitude != null && currentLongitude != null
        ? LatLng(currentLatitude, currentLongitude)
        : const LatLng(9.03, 38.74);

    final selectedData = await Navigator.push<Map<String, dynamic>>(
      context,
      MaterialPageRoute(
        builder: (context) => ShipmentLocationPickerScreen(
          title: title,
          initialPoint: initialPoint,
        ),
      ),
    );

    if (selectedData == null || !mounted) {
      return;
    }

    final selectedPoint = selectedData['point'] as LatLng;

    setState(() {
      controllers.latitude.text = selectedPoint.latitude.toStringAsFixed(6);
      controllers.longitude.text = selectedPoint.longitude.toStringAsFixed(6);

      if (selectedData['label'] != null) {
        controllers.label.text = selectedData['label'];
      }
      if (selectedData['city'] != null) {
        controllers.city.text = selectedData['city'];
      }
      if (selectedData['region'] != null) {
        controllers.region.text = selectedData['region'];
      }
      if (selectedData['addressLine1'] != null) {
        controllers.addressLine1.text = selectedData['addressLine1'];
      }
      final addrLine2 = selectedData['addressLine2'] as String?;
      if (addrLine2 != null && addrLine2.isNotEmpty) {
        controllers.addressLine2.text = addrLine2;
      }
    });
  }

  Future<void> _selectTruckType(TruckType truckType) async {
    if (_volumeM3Value > 0 &&
        blocksBelowMinimumVolume(
          _volumeM3Value,
          truckType.minimumVolumeM3,
          truckType.minimumVolumeEnforcement,
        )) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(_minimumVolumeMessage(truckType, blocked: true)),
        ),
      );
      return;
    }

    final confirmed = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (context) => TruckPreviewScreen(truckType: truckType),
      ),
    );

    if (confirmed != true || !mounted) {
      return;
    }

    setState(() {
      _selectedTruckType = truckType;
      _selectedVehicleCategoryCode = truckType.value;
      _truckTypeController.text = truckType.title;
    });
  }

  Future<void> _addCargoPhoto() async {
    if (_cargoPhotos.any((item) => item.isUploading)) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('cargo.request.waitForUpload'))),
      );
      return;
    }

    final picker = ImagePicker();
    XFile? pickedFile;
    try {
      pickedFile = await picker.pickImage(
        source: ImageSource.camera,
        imageQuality: 85,
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(context.tr('error.generic'))));
      }
      return;
    }
    if (pickedFile == null) {
      return;
    }

    if (!mounted) return;

    final bytes = await pickedFile.readAsBytes();
    final item = _CargoPhotoItem()
      ..fileName = pickedFile.name
      ..previewBytes = bytes;

    setState(() {
      _cargoPhotos.add(item);
    });

    await _uploadCargoItem(item, isReplaced: false);
  }

  Future<void> _replaceCargoPhoto(int index) async {
    final item = _cargoPhotos[index];
    if (item.isUploading) {
      return;
    }

    final picker = ImagePicker();
    XFile? pickedFile;
    try {
      pickedFile = await picker.pickImage(
        source: ImageSource.camera,
        imageQuality: 85,
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(context.tr('error.generic'))));
      }
      return;
    }
    if (pickedFile == null) {
      return;
    }

    if (!mounted) return;

    final bytes = await pickedFile.readAsBytes();
    setState(() {
      item.fileName = pickedFile!.name;
      item.previewBytes = bytes;
      item.uploadedUrl = null;
    });

    await _uploadCargoItem(item, isReplaced: true);
  }

  /// Uploads a cargo photo item, keeping its local bytes so a failed upload can
  /// be retried in place (C-2). On a transport failure the user is offered a
  /// Retry action via [showRetrySnackBar]; business/server errors still surface
  /// the friendly message without pretending a retry will help.
  Future<void> _uploadCargoItem(
    _CargoPhotoItem item, {
    required bool isReplaced,
  }) async {
    if (item.isUploading ||
        item.fileName == null ||
        item.previewBytes == null) {
      return;
    }

    setState(() {
      item.isUploading = true;
      item.error = null;
    });

    try {
      final uploadedUrl = await _uploadCargoPhoto(
        fileName: item.fileName!,
        bytes: item.previewBytes!,
      );
      if (!mounted) {
        return;
      }
      setState(() {
        item.uploadedUrl = uploadedUrl;
        item.isUploading = false;
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            context.tr(
              isReplaced
                  ? 'cargo.request.photoReplaced'
                  : 'cargo.request.photoUploaded',
            ),
          ),
        ),
      );
    } catch (e) {
      NetworkErrorMapper.debugLog(e, 'CargoPhotoUpload');
      if (!mounted) {
        return;
      }
      setState(() {
        item.isUploading = false;
        item.error = context.tr('cargo.request.uploadFailed');
      });
      showRetrySnackBar(
        context,
        message: context.tr('cargo.request.photoUploadFailed'),
        onRetry: () => _uploadCargoItem(item, isReplaced: isReplaced),
      );
    }
  }

  void _removeCargoPhoto(int index) {
    setState(() {
      _cargoPhotos[index].dispose();
      _cargoPhotos.removeAt(index);
    });
  }

  /// Uploads a cargo photo with a pre-signed URL from order-service
  /// (`POST /orders/photos/upload-url`, storage-kit) and returns the storage key
  /// that goes into `cargoPhotos` (replaces the old ImgBB proxy).
  Future<String> _uploadCargoPhoto({
    required String fileName,
    required List<int> bytes,
  }) async {
    final token = await ref.read(authProvider.notifier).getValidAccessToken();
    if (token == null || token.isEmpty) {
      throw Exception('Not authenticated');
    }
    return ref.read(shipmentRepositoryProvider).uploadCargoPhoto(
          bytes: bytes,
          contentType: imageMediaTypeForBytes(bytes).mimeType,
        );
  }

  Map<String, dynamic>? _buildPayload() {
    final flatMaterials = _flattenMaterials(_catalogMaterials);
    final itemsPayload = _cargoItems
        .where(
          (i) =>
              i.materialCategoryId != null &&
              (double.tryParse(i.quantityController.text.trim()) ?? 0) > 0,
        )
        .map(
          (i) => {
            'materialCategoryId': i.materialCategoryId!,
            'unitId': i.unitId ?? '',
            'quantity': double.parse(i.quantityController.text.trim()),
          },
        )
        .toList();

    String cargoType = _cargoTypeController.text.trim();
    if (cargoType.isEmpty && itemsPayload.isNotEmpty) {
      cargoType = _cargoItems
          .map(
            (i) => flatMaterials
                .firstWhereOrNull((m) => m.id == i.materialCategoryId)
                ?.displayName,
          )
          .whereType<String>()
          .join(', ');
      if (cargoType.isEmpty) cargoType = 'Cargo';
    }

    String cargoDescription = _cargoDescriptionController.text.trim();
    if (cargoDescription.isEmpty) {
      cargoDescription = cargoType.isNotEmpty
          ? cargoType
          : 'Standard cargo shipment';
    }

    final weightKg = _weightKgValue;
    final volumeM3 = _volumeM3Value > 0
        ? _volumeM3Value
        : (double.tryParse(_volumeM3Controller.text.trim()) ?? 0.1);
    final selectedVehicleCode = _selectedTruckType?.value ?? '';
    final truckType = legacyTruckTypeForCategoryCode(selectedVehicleCode);
    final vehicleCategory = _selectedVehicleCategoryCode ?? selectedVehicleCode;
    final scheduledUtc = _shipNow
        ? DateTime.now().toUtc()
        : _pickupSchedule?.toUtc();
    final pickupScheduleIso = scheduledUtc?.toIso8601String();
    final pickupSchedule = pickupScheduleIso ?? '';

    final cargoPhotos = _cargoPhotos
        .map((item) => item.uploadedUrl?.trim() ?? '')
        .where((value) => value.isNotEmpty)
        .toList();

    if (cargoType.isEmpty ||
        weightKg <= 0 ||
        truckType.isEmpty ||
        _selectedMinimumBlockMessage() != null ||
        pickupSchedule.isEmpty ||
        _cargoPhotos.any((item) => item.isUploading) ||
        !_pickup.isComplete ||
        !_destination.isComplete) {
      return null;
    }

    final effectiveScheduleType = _shipNow || _showNearScheduleWarning
        ? 'instant'
        : 'scheduled';

    final payload = <String, dynamic>{
      'cargoType': cargoType,
      'cargoDescription': cargoDescription,
      'weightKg': weightKg,
      'volumeM3': volumeM3,
      'fragile': _fragile,
      'requiresLiftgate': _requiresLiftgate,
      'cargoPhotos': cargoPhotos,
      'truckType': truckType,
      'vehicleCategory': vehicleCategory,
      'deliveryUrgency': _deliveryUrgency,
      'scheduleType': effectiveScheduleType,
      'pickupScheduleCalendar': _pickupCalendarType.name,
      'pickupScheduleIso': pickupScheduleIso,
      'pickupSchedule': pickupSchedule,
      'pickup': _pickup.toJson(),
      'destination': _destination.toJson(),
      'distanceKm': _calculateDistanceKm(),
    };
    if (itemsPayload.isNotEmpty) {
      payload['items'] = itemsPayload;
    }
    return payload;
  }

  double _calculateDistanceKm() {
    final pickupLat = double.tryParse(_pickup.latitude.text.trim());
    final pickupLng = double.tryParse(_pickup.longitude.text.trim());
    final destLat = double.tryParse(_destination.latitude.text.trim());
    final destLng = double.tryParse(_destination.longitude.text.trim());

    if (pickupLat == null ||
        pickupLng == null ||
        destLat == null ||
        destLng == null) {
      return 0.0;
    }

    const distanceCalc = Distance();
    final meters = distanceCalc.as(
      LengthUnit.Meter,
      LatLng(pickupLat, pickupLng),
      LatLng(destLat, destLng),
    );
    return meters / 1000.0;
  }

  Future<void> _reviewRequest() async {
    final minimumError = _selectedMinimumBlockMessage();
    if (minimumError != null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(minimumError)));
      return;
    }

    setState(() {
      _isSubmitting = true;
      _showValidationErrors = true;
    });
    final payload = _buildPayload();
    if (payload == null) {
      if (!mounted) return;
      setState(() => _isSubmitting = false);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('cargo.request.validationRequired'))),
      );
      return;
    }

    await Navigator.pushNamed(context, '/price_estimation', arguments: payload);
    if (!mounted) return;
    setState(() => _isSubmitting = false);
  }

  void _toggleSection(_ExpandedSection section) {
    setState(() {
      if (_expandedSection == section) {
        _expandedSection = _ExpandedSection.none;
      } else {
        _expandedSection = section;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      body: SafeArea(
        top: false,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const BrandedHeader(
              child: PageHeader(titleKey: 'cargo.request.title'),
            ),
            // ── Sticky stepper ─────────────────────────────────────────────
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 8),
              child: ShipmentStepper(
                currentStep: ShipmentFlowStep.requestDetails,
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 18),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    _buildAccordionCard(
                      section: _ExpandedSection.cargoDetails,
                      icon: Icons.inventory_2_outlined,
                      title: context.tr('cargo.request.cargoDetails'),
                      summary: _sectionSummary([
                        _cargoTypeController.text,
                        _weightKgValue > 0
                            ? '${_weightKgValue} ${_weightUnit == 'kg' ? 'kg' : 't'}'
                            : '',
                        _selectedTruckType != null
                            ? _localizedTruckTitle(_selectedTruckType!)
                            : '',
                      ]),
                      completionStatus: '',
                      body: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          if (_isLoadingCatalog) ...[
                            _buildCargoCatalogSkeleton(),
                            const SizedBox(height: 14),
                          ] else if (_catalogMaterials.isNotEmpty) ...[
                            _buildMultiItemSection(),
                            const SizedBox(height: 14),
                          ] else ...[
                            _buildCatalogErrorState(),
                            const SizedBox(height: 14),
                          ],
                          _buildTextField(
                            label: context.tr('cargo.request.cargoDescription'),
                            controller: _cargoDescriptionController,
                            hintText: context.tr(
                              'cargo.request.cargoDescriptionHint',
                            ),
                            maxLines: 4,
                            showError:
                                _showValidationErrors &&
                                _cargoDescriptionController.text
                                    .trim()
                                    .isEmpty &&
                                _catalogMaterials.isEmpty,
                          ),
                          const SizedBox(height: 14),
                          if (_isLoadingCatalog) ...[
                            _buildSummaryBadgeSkeleton(),
                            const SizedBox(height: 14),
                          ] else if (_catalogMaterials.isNotEmpty) ...[
                            _buildLoadSummaryBadge(),
                            const SizedBox(height: 14),
                          ],
                          _buildTruckTypeSelector(),
                          const SizedBox(height: 14),
                          if (scheduledShipmentEnabled) ...[
                            _buildShipNowToggle(),
                            const SizedBox(height: 14),
                          ],
                          if (!_shipNow) _buildDateTimeField(),
                          if (!_shipNow) const SizedBox(height: 14),
                          if (!_shipNow && _showNearScheduleWarning)
                            Container(
                              padding: const EdgeInsets.all(12),
                              decoration: BoxDecoration(
                                color: appColors.warning.withValues(
                                  alpha: 0.12,
                                ),
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: appColors.warning.withValues(
                                    alpha: 0.3,
                                  ),
                                ),
                              ),
                              child: Row(
                                children: [
                                  Icon(
                                    Icons.info_outline,
                                    color: appColors.warning,
                                    size: 20,
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Text(
                                      'This is less than 3 hours away — it will be treated\nas an instant shipment.',
                                      style: TextStyle(
                                        color: appColors.warning,
                                        fontSize: 13,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          if (!_shipNow && _showNearScheduleWarning)
                            const SizedBox(height: 14),
                        ],
                      ),
                    ),
                    _buildAccordionCard(
                      section: _ExpandedSection.additionalDetails,
                      icon: Icons.tune_outlined,
                      title: context.tr('cargo.request.additionalDetails'),
                      summary: _sectionSummary([
                        if (_deliveryUrgency == 'urgent')
                          context.tr('cargo.request.urgent')
                        else if (_deliveryUrgency == 'standard')
                          context.tr('cargo.request.standard')
                        else
                          context.tr('cargo.request.flexible'),
                      ]),
                      completionStatus: '',
                      body: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          _buildUrgencyDropdown(),
                          const SizedBox(height: 14),
                          Text(
                            context.tr('cargo.request.cargoPhotos'),
                            style: TextStyle(
                              color: appColors.primaryText,
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            context.tr('cargo.request.photoInstruction'),
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 12,
                            ),
                          ),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 10,
                            runSpacing: 10,
                            children: [
                              ..._cargoPhotos.asMap().entries.map((entry) {
                                return _buildCargoPhotoCard(
                                  entry.key,
                                  entry.value,
                                );
                              }),
                              GestureDetector(
                                onTap: _addCargoPhoto,
                                child: Container(
                                  width: 80,
                                  height: 80,
                                  decoration: BoxDecoration(
                                    color: appColors.surfaceVariant,
                                    borderRadius: BorderRadius.circular(10),
                                    border: Border.all(
                                      color: appColors.outline,
                                    ),
                                  ),
                                  child: Icon(
                                    Icons.add,
                                    color: appColors.accent,
                                    size: 32,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 14),
                          SwitchListTile.adaptive(
                            contentPadding: EdgeInsets.zero,
                            value: _fragile,
                            onChanged: (value) =>
                                setState(() => _fragile = value),
                            title: Text(
                              context.tr('price.estimate.fragile'),
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            subtitle: Text(
                              context.tr('cargo.request.fragileSubtitle'),
                              style: TextStyle(color: appColors.secondaryText),
                            ),
                            secondary: Icon(
                              Icons.warning_amber_rounded,
                              color: appColors.accent,
                            ),
                            activeThumbColor: appColors.primaryAction,
                          ),
                          SwitchListTile.adaptive(
                            contentPadding: EdgeInsets.zero,
                            value: _requiresLiftgate,
                            onChanged: (value) =>
                                setState(() => _requiresLiftgate = value),
                            title: Text(
                              context.tr('cargo.request.requiresLiftgate'),
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            subtitle: Text(
                              context.tr('cargo.request.liftgateSubtitle'),
                              style: TextStyle(color: appColors.secondaryText),
                            ),
                            secondary: Icon(
                              Icons.elevator_outlined,
                              color: appColors.accent,
                            ),
                            activeThumbColor: appColors.primaryAction,
                          ),
                        ],
                      ),
                    ),
                    _buildAccordionCard(
                      section: _ExpandedSection.pickup,
                      icon: Icons.place_outlined,
                      title: _localizedLocationTitle('Pickup'),
                      summary: _sectionSummary([
                        _pickup.label.text,
                        _pickup.addressLine1.text,
                        _pickup.city.text,
                      ]),
                      completionStatus: '',
                      body: _buildLocationFields('Pickup', _pickup),
                    ),
                    _buildAccordionCard(
                      section: _ExpandedSection.destination,
                      icon: Icons.place_outlined,
                      title: _localizedLocationTitle('Destination'),
                      summary: _sectionSummary([
                        _destination.label.text,
                        _destination.addressLine1.text,
                        _destination.city.text,
                      ]),
                      completionStatus: '',
                      body: _buildLocationFields('Destination', _destination),
                    ),
                    const SizedBox(height: 6),
                    ElevatedButton(
                      onPressed: _isSubmitting ? null : _reviewRequest,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: appColors.primaryAction,
                        padding: const EdgeInsets.symmetric(vertical: 18),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(16),
                        ),
                      ),
                      child: _isSubmitting
                          ? const SizedBox(
                              width: 20,
                              height: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                valueColor: AlwaysStoppedAnimation<Color>(
                                  Colors.white,
                                ),
                              ),
                            )
                          : Text(
                              context.tr('cargo.request.reviewRequest'),
                              style: const TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                    ),
                    const SizedBox(height: 16),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildAccordionCard({
    required _ExpandedSection section,
    required IconData icon,
    required String title,
    required String summary,
    required String completionStatus,
    required Widget body,
  }) {
    final appColors = context.appColors;
    final isExpanded = _expandedSection == section;
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(24),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.06),
            blurRadius: 24,
            offset: Offset(0, 10),
          ),
        ],
      ),
      child: Column(
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(24),
            onTap: () => _toggleSection(section),
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Row(
                children: [
                  Icon(icon, color: appColors.accent, size: 20),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          style: TextStyle(
                            color: appColors.primaryText,
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        if (!isExpanded && summary.isNotEmpty)
                          Padding(
                            padding: const EdgeInsets.only(top: 3),
                            child: Text(
                              summary,
                              style: TextStyle(
                                color: appColors.secondaryText,
                                fontSize: 12,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (completionStatus.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: Text(
                        completionStatus,
                        style: TextStyle(
                          color: appColors.secondaryText,
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  AnimatedRotation(
                    turns: isExpanded ? 0.5 : 0,
                    duration: const Duration(milliseconds: 200),
                    child: Container(
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: appColors.outline,
                          width: 1.2,
                        ),
                      ),
                      padding: const EdgeInsets.all(2),
                      child: Icon(
                        Icons.keyboard_arrow_down,
                        color: appColors.secondaryText,
                        size: 18,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          AnimatedSize(
            duration: const Duration(milliseconds: 200),
            curve: Curves.easeInOut,
            alignment: Alignment.topCenter,
            child: isExpanded
                ? Padding(
                    padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
                    child: body,
                  )
                : const SizedBox.shrink(),
          ),
        ],
      ),
    );
  }

  Widget _buildTextField({
    required String label,
    required TextEditingController controller,
    required String hintText,
    int maxLines = 1,
    TextInputType keyboardType = TextInputType.text,
    IconData? prefixIcon,
    bool readOnly = false,
    VoidCallback? onTap,
    bool showError = false,
    List<TextInputFormatter>? inputFormatters,
  }) {
    final appColors = context.appColors;
    final errorBorder = OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: const BorderSide(color: Colors.redAccent, width: 1.4),
    );
    final normalBorder = OutlineInputBorder(
      borderRadius: BorderRadius.circular(14),
      borderSide: BorderSide(color: appColors.outline, width: 1.0),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(
            color: appColors.secondaryText,
            fontSize: 10,
            letterSpacing: 1.2,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: controller,
          maxLines: maxLines,
          keyboardType: keyboardType,
          readOnly: readOnly,
          onTap: onTap,
          inputFormatters: inputFormatters,
          style: TextStyle(color: appColors.primaryText),
          decoration: InputDecoration(
            filled: true,
            fillColor: appColors.surfaceVariant,
            border: showError ? errorBorder : normalBorder,
            enabledBorder: showError ? errorBorder : normalBorder,
            focusedBorder: showError
                ? errorBorder
                : OutlineInputBorder(
                    borderRadius: BorderRadius.circular(14),
                    borderSide: BorderSide(color: appColors.accent, width: 1.4),
                  ),
            errorBorder: errorBorder,
            focusedErrorBorder: errorBorder,
            errorText: showError
                ? context.tr('cargo.request.fieldRequired')
                : null,
            errorStyle: const TextStyle(color: Colors.redAccent, fontSize: 12),
            hintText: hintText,
            hintStyle: TextStyle(color: appColors.secondaryText),
            prefixIcon: prefixIcon == null
                ? null
                : Icon(prefixIcon, color: appColors.accent, size: 20),
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 14,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildWeightField() {
    final appColors = context.appColors;
    final showError = _showValidationErrors && _weightKgValue <= 0;

    final label = context.tr('cargo.request.cargoWeight');
    String formatInputValue() {
      if (_weightUnit == 'kg') {
        return _weightKgValue > 0
            ? _weightKgValue.toStringAsFixed(_weightKgValue % 1 == 0 ? 0 : 2)
            : '';
      }
      return _weightKgValue > 0
          ? (_weightKgValue / 1000).toStringAsFixed(2)
          : '';
    }

    void syncControllerFromKg() {
      _weightKgController.text = formatInputValue();
    }

    void changeUnit(String unit) {
      if (unit == _weightUnit) {
        return;
      }
      setState(() {
        _weightUnit = unit;
        syncControllerFromKg();
      });
    }

    Widget buildUnitDropdown() {
      return PopupMenuButton<String>(
        tooltip: context.tr('cargo.request.selectWeightUnit'),
        padding: EdgeInsets.zero,
        onSelected: (value) => changeUnit(value),
        itemBuilder: (context) => [
          const PopupMenuItem(value: 'kg', child: Text('kg')),
          PopupMenuItem(
            value: 'tons',
            child: Text(context.tr('cargo.request.tonsUnit')),
          ),
        ],
        child: Container(
          width: 36,
          height: 36,
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: Theme.of(context).colorScheme.outlineVariant,
            ),
          ),
          child: const Center(
            child: Icon(Icons.arrow_drop_down_rounded, size: 20),
          ),
        ),
      );
    }

    Widget buildWeightInput() {
      return TextField(
        controller: _weightKgController,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[0-9.]'))],
        onChanged: (value) {
          final parsed = double.tryParse(value);
          setState(() {
            if (parsed == null || parsed <= 0) {
              _weightKgValue = 0;
              return;
            }
            _weightKgValue = _weightUnit == 'kg' ? parsed : parsed * 1000;
          });
        },
        decoration: InputDecoration(
          isDense: true,
          hintText: _weightUnit == 'kg' ? '1200' : '1.20',
          border: InputBorder.none,
          contentPadding: const EdgeInsets.symmetric(vertical: 10),
          hintStyle: TextStyle(color: appColors.secondaryText),
        ),
        style: TextStyle(
          color: showError ? Colors.redAccent : appColors.primaryText,
          fontSize: 16,
          fontWeight: FontWeight.w700,
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(
            color: appColors.secondaryText,
            fontSize: 10,
            letterSpacing: 1.2,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: appColors.surfaceVariant,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: showError ? Colors.redAccent : appColors.outline,
              width: 1.0,
            ),
          ),
          child: Row(
            children: [
              Icon(Icons.scale_outlined, color: appColors.accent, size: 20),
              const SizedBox(width: 10),
              Expanded(child: buildWeightInput()),
              const SizedBox(width: 8),
              SizedBox(width: 36, child: buildUnitDropdown()),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildUrgencyDropdown() {
    final appColors = context.appColors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          context.tr('cargo.request.deliveryUrgency'),
          style: TextStyle(
            color: appColors.primaryText,
            fontSize: 10,
            letterSpacing: 1.2,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        Container(
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            borderRadius: BorderRadius.circular(16),
          ),
          child: DropdownButtonFormField<String>(
            isExpanded: true,
            initialValue: _deliveryUrgency,
            iconEnabledColor: appColors.accent,
            dropdownColor: appColors.surface,
            style: TextStyle(color: appColors.primaryText, fontSize: 16),
            items: [
              DropdownMenuItem(
                value: 'urgent',
                child: Text(context.tr('cargo.request.urgent')),
              ),
              DropdownMenuItem(
                value: 'standard',
                child: Text(context.tr('cargo.request.standard')),
              ),
              DropdownMenuItem(
                value: 'flexible',
                child: Text(context.tr('cargo.request.flexible')),
              ),
            ],
            onChanged: (value) {
              if (value != null) {
                setState(() => _deliveryUrgency = value);
              }
            },
            decoration: const InputDecoration(
              border: InputBorder.none,
              contentPadding: EdgeInsets.symmetric(
                horizontal: 14,
                vertical: 14,
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildCargoCatalogSkeleton() {
    final appColors = context.appColors;
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: appColors.surfaceVariant.withValues(alpha: 0.35),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: appColors.outline.withValues(alpha: 0.4)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Container(
                width: 100,
                height: 14,
                decoration: BoxDecoration(
                  color: appColors.outline.withValues(alpha: 0.25),
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
              Container(
                width: 44,
                height: 12,
                decoration: BoxDecoration(
                  color: appColors.outline.withValues(alpha: 0.18),
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Container(
            height: 48,
            decoration: BoxDecoration(
              color: appColors.surface,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: appColors.outline.withValues(alpha: 0.3),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Container(
            height: 48,
            decoration: BoxDecoration(
              color: appColors.surface,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: appColors.outline.withValues(alpha: 0.3),
              ),
            ),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                flex: 3,
                child: Container(
                  height: 48,
                  decoration: BoxDecoration(
                    color: appColors.surface,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: appColors.outline.withValues(alpha: 0.3),
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                flex: 2,
                child: Container(
                  height: 48,
                  decoration: BoxDecoration(
                    color: appColors.surface,
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: appColors.outline.withValues(alpha: 0.3),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildSummaryBadgeSkeleton() {
    final appColors = context.appColors;
    return Container(
      height: 52,
      decoration: BoxDecoration(
        color: appColors.accent.withValues(alpha: 0.05),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: appColors.accent.withValues(alpha: 0.15),
          width: 1.2,
        ),
      ),
    );
  }

  Widget _buildCatalogErrorState() {
    final appColors = context.appColors;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: appColors.surfaceVariant.withValues(alpha: 0.35),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: appColors.outline.withValues(alpha: 0.4)),
      ),
      child: Row(
        children: [
          Icon(
            Icons.cloud_off_rounded,
            color: appColors.secondaryText,
            size: 20,
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              'Could not load cargo categories',
              style: TextStyle(color: appColors.secondaryText, fontSize: 13),
            ),
          ),
          TextButton(
            onPressed: () async {
              setState(() {
                _isLoadingCatalog = true;
              });
              ref.invalidate(pricingCatalogProvider);
              await _loadCatalog();
            },
            child: const Text('Retry'),
          ),
        ],
      ),
    );
  }

  Widget _buildLoadSummaryBadge() {
    final appColors = context.appColors;
    final weightStr = _weightKgValue >= 1000
        ? '${(_weightKgValue / 1000).toStringAsFixed(2)} t (${_weightKgValue.toStringAsFixed(0)} kg)'
        : '${_weightKgValue.toStringAsFixed(_weightKgValue % 1 == 0 ? 0 : 1)} kg';
    final volumeStr = '${_volumeM3Value.toStringAsFixed(2)} m³';

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: appColors.accent.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: appColors.accent.withValues(alpha: 0.25),
          width: 1.2,
        ),
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: appColors.accent.withValues(alpha: 0.15),
              shape: BoxShape.circle,
            ),
            child: Icon(
              Icons.local_shipping_outlined,
              color: appColors.accent,
              size: 20,
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Estimated Total Load',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: appColors.secondaryText,
                    letterSpacing: 0.5,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  _weightKgValue > 0
                      ? '$weightStr  •  $volumeStr'
                      : 'No items added yet',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: _weightKgValue > 0
                        ? appColors.primaryText
                        : appColors.secondaryText,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildMultiItemSection() {
    final appColors = context.appColors;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(
              context.tr('cargo.request.materials'),
              style: TextStyle(
                color: appColors.primaryText,
                fontSize: 11,
                letterSpacing: 1.1,
                fontWeight: FontWeight.w700,
              ),
            ),
            Text(
              '${_cargoItems.length} ${_cargoItems.length == 1 ? context.tr('cargo.request.item') : '${context.tr('cargo.request.item')}s'}',
              style: TextStyle(color: appColors.secondaryText, fontSize: 12),
            ),
          ],
        ),
        const SizedBox(height: 10),
        ..._cargoItems.asMap().entries.map((entry) {
          final index = entry.key;
          final item = entry.value;

          final currentParent =
              _catalogMaterials.firstWhereOrNull(
                (c) => c.id == item.parentCategoryId,
              ) ??
              _catalogMaterials.firstOrNull;
          final availableSubcategories =
              currentParent?.children ?? <MaterialCategoryModel>[];

          final activeSubcategory =
              availableSubcategories.firstWhereOrNull(
                (s) => s.id == item.subcategoryId,
              ) ??
              (availableSubcategories.isNotEmpty
                  ? availableSubcategories.first
                  : currentParent);

          List<UnitModel> availableUnits = [];
          if (activeSubcategory != null && activeSubcategory.units.isNotEmpty) {
            final allowedUnitIds = activeSubcategory.units
                .map((u) => u.unitId)
                .toSet();
            availableUnits = _catalogUnits
                .where((u) => allowedUnitIds.contains(u.id))
                .toList();
          } else if (currentParent != null && currentParent.units.isNotEmpty) {
            final allowedUnitIds = currentParent.units
                .map((u) => u.unitId)
                .toSet();
            availableUnits = _catalogUnits
                .where((u) => allowedUnitIds.contains(u.id))
                .toList();
          }
          if (availableUnits.isEmpty) {
            availableUnits = _catalogUnits;
          }

          return Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: appColors.surfaceVariant.withValues(alpha: 0.5),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: appColors.outline.withValues(alpha: 0.6),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      '${context.tr('cargo.request.item')} ${index + 1}',
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (_cargoItems.length > 1)
                      InkWell(
                        onTap: () {
                          setState(() {
                            _cargoItems.removeAt(index).dispose();
                            _recalculateTotalsFromItems();
                          });
                        },
                        child: const Padding(
                          padding: EdgeInsets.all(4),
                          child: Icon(
                            Icons.close_rounded,
                            size: 18,
                            color: Colors.redAccent,
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 10),
                DropdownButtonFormField<String>(
                  value: currentParent?.id,
                  isExpanded: true,
                  decoration: InputDecoration(
                    labelText: 'Category',
                    prefixIcon: const Icon(Icons.category_outlined, size: 18),
                    contentPadding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 8,
                    ),
                    border: OutlineInputBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                  items: _catalogMaterials.map((cat) {
                    return DropdownMenuItem<String>(
                      value: cat.id,
                      child: Text(
                        cat.name,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    );
                  }).toList(),
                  onChanged: (newParentId) {
                    if (newParentId == null ||
                        newParentId == item.parentCategoryId) {
                      return;
                    }
                    setState(() {
                      item.parentCategoryId = newParentId;
                      final parent = _catalogMaterials.firstWhereOrNull(
                        (c) => c.id == newParentId,
                      );
                      if (parent != null && parent.children.isNotEmpty) {
                        item.subcategoryId = parent.children.first.id;
                        final child = parent.children.first;
                        if (child.units.isNotEmpty) {
                          final def =
                              child.units.firstWhereOrNull(
                                (u) => u.isDefault,
                              ) ??
                              child.units.first;
                          item.unitId = def.unitId;
                        } else if (parent.units.isNotEmpty) {
                          item.unitId = parent.units.first.unitId;
                        }
                      } else if (parent != null) {
                        item.subcategoryId = parent.id;
                        if (parent.units.isNotEmpty) {
                          item.unitId = parent.units.first.unitId;
                        }
                      }
                      _recalculateTotalsFromItems();
                    });
                  },
                ),
                const SizedBox(height: 10),
                if (availableSubcategories.isNotEmpty) ...[
                  DropdownButtonFormField<String>(
                    value: item.subcategoryId,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: 'Subcategory',
                      prefixIcon: const Icon(
                        Icons.subdirectory_arrow_right_rounded,
                        size: 18,
                      ),
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(10),
                      ),
                    ),
                    items: availableSubcategories.map((sub) {
                      return DropdownMenuItem<String>(
                        value: sub.id,
                        child: Text(
                          sub.name,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontSize: 13),
                        ),
                      );
                    }).toList(),
                    onChanged: (newSubId) {
                      if (newSubId == null || newSubId == item.subcategoryId) {
                        return;
                      }
                      setState(() {
                        item.subcategoryId = newSubId;
                        final sub = availableSubcategories.firstWhereOrNull(
                          (s) => s.id == newSubId,
                        );
                        if (sub != null && sub.units.isNotEmpty) {
                          final def =
                              sub.units.firstWhereOrNull((u) => u.isDefault) ??
                              sub.units.first;
                          item.unitId = def.unitId;
                        } else if (currentParent != null &&
                            currentParent.units.isNotEmpty) {
                          item.unitId = currentParent.units.first.unitId;
                        }
                        _recalculateTotalsFromItems();
                      });
                    },
                  ),
                  const SizedBox(height: 10),
                ],
                Row(
                  children: [
                    Expanded(
                      flex: 3,
                      child: DropdownButtonFormField<String>(
                        value: item.unitId,
                        isExpanded: true,
                        decoration: InputDecoration(
                          labelText: context.tr('cargo.request.unit'),
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 8,
                          ),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        items: availableUnits.map((u) {
                          return DropdownMenuItem<String>(
                            value: u.id,
                            child: Text(
                              '${u.name} (${u.symbol})',
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 12),
                            ),
                          );
                        }).toList(),
                        onChanged: (newUnitId) {
                          if (newUnitId == null) return;
                          setState(() {
                            item.unitId = newUnitId;
                            _recalculateTotalsFromItems();
                          });
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      flex: 2,
                      child: TextFormField(
                        controller: item.quantityController,
                        keyboardType: const TextInputType.numberWithOptions(
                          decimal: true,
                        ),
                        decoration: InputDecoration(
                          labelText: context.tr('cargo.request.quantity'),
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 8,
                          ),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                        inputFormatters: [
                          FilteringTextInputFormatter.allow(RegExp(r'[0-9.]')),
                        ],
                        onChanged: (_) {
                          _recalculateTotalsFromItems();
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ),
          );
        }),
        OutlinedButton.icon(
          onPressed: () {
            setState(() {
              final newItem = _CargoItemDraft();
              _initItemDefaults(newItem);
              _cargoItems.add(newItem);
              _recalculateTotalsFromItems();
            });
          },
          icon: const Icon(Icons.add, size: 18),
          label: Text(context.tr('cargo.request.addItem')),
          style: OutlinedButton.styleFrom(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(10),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildTruckTypeSelector() {
    final appColors = context.appColors;
    final hasError = _showValidationErrors && _selectedTruckType == null;
    final minimumError = _selectedMinimumBlockMessage();
    final minimumWarning = _selectedMinimumWarningMessage();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          context.tr('cargo.request.truckType'),
          style: TextStyle(
            color: appColors.primaryText,
            fontSize: 10,
            letterSpacing: 1.2,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 10),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(18),
            border: Border.all(
              color: hasError ? Colors.redAccent : appColors.outline,
              width: 1.2,
            ),
          ),
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            children: _availableTruckTypes.map((truck) {
              final isSelected = _selectedTruckType?.id == truck.id;
              return InkWell(
                borderRadius: BorderRadius.circular(20),
                onTap: () => _selectTruckType(truck),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 14,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: isSelected
                        ? Theme.of(context).colorScheme.surfaceContainerHighest
                        : Theme.of(context).colorScheme.surface,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(
                      color: appColors.outline,
                      width: isSelected ? 1.2 : 1,
                    ),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(truck.icon, color: appColors.accent, size: 16),
                      const SizedBox(width: 6),
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            _localizedTruckTitle(truck),
                            style: TextStyle(
                              color: appColors.primaryText,
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          Text(
                            _localizedTruckSubtitle(truck),
                            style: TextStyle(
                              color: appColors.secondaryText,
                              fontSize: 10,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          if (truck.minimumVolumeM3 != null)
                            Text(
                              context
                                  .tr('cargo.request.minimumVolumeShort')
                                  .replaceAll(
                                    '{volume}',
                                    _formatVolumeM3(truck.minimumVolumeM3!),
                                  ),
                              style: TextStyle(
                                color: appColors.accent,
                                fontSize: 10,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                        ],
                      ),
                      if (isSelected) ...[
                        const SizedBox(width: 6),
                        Icon(
                          Icons.check_circle,
                          color: appColors.accent,
                          size: 16,
                        ),
                      ],
                    ],
                  ),
                ),
              );
            }).toList(),
          ),
        ),
        if (minimumError != null) ...[
          const SizedBox(height: 8),
          _buildMinimumVolumeNotice(minimumError, isBlocking: true),
        ] else if (minimumWarning != null) ...[
          const SizedBox(height: 8),
          _buildMinimumVolumeNotice(minimumWarning, isBlocking: false),
        ],
      ],
    );
  }

  Widget _buildMinimumVolumeNotice(String message, {required bool isBlocking}) {
    final color = isBlocking ? Colors.redAccent : Colors.orange;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            isBlocking ? Icons.error_outline : Icons.warning_amber_rounded,
            color: color,
            size: 16,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: TextStyle(
                color: color,
                fontSize: 11,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildShipNowToggle() {
    final appColors = context.appColors;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          context.tr('cargo.request.pickupSchedule'),
          style: TextStyle(
            color: appColors.primaryText,
            fontSize: 10,
            letterSpacing: 1.2,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            Expanded(
              child: _buildChip(
                selected: _shipNow,
                label: context.tr('cargo.request.shipNow'),
                appColors: appColors,
                onTap: () {
                  setState(() {
                    _shipNow = true;
                    _showNearScheduleWarning = false;
                    _pickupSchedule = DateTime.now();
                    _pickupScheduleController.text = '';
                  });
                },
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: _buildChip(
                selected: !_shipNow,
                label: context.tr('cargo.request.scheduleLater'),
                appColors: appColors,
                onTap: () {
                  setState(() {
                    _shipNow = false;
                    _showNearScheduleWarning = false;
                    _pickupSchedule = null;
                    _pickupScheduleController.text = '';
                  });
                },
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildChip({
    required bool selected,
    required String label,
    required AppSemanticColors appColors,
    required VoidCallback onTap,
  }) {
    final chipColor = appColors.primaryAction;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(24),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 200),
        padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 16),
        decoration: BoxDecoration(
          color: selected ? chipColor : Colors.transparent,
          borderRadius: BorderRadius.circular(24),
          border: Border.all(
            color: selected ? chipColor : appColors.outline,
            width: 1.2,
          ),
        ),
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Flexible(
              child: Text(
                label,
                style: TextStyle(
                  color: selected ? Colors.white : appColors.secondaryText,
                  fontWeight: FontWeight.w700,
                  fontSize: 13,
                ),
                overflow: TextOverflow.ellipsis,
              ),
            ),
            if (selected) ...[
              const SizedBox(width: 6),
              Icon(Icons.check, color: appColors.accent, size: 18),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildDateTimeField() {
    final appColors = context.appColors;
    final hasError =
        _showValidationErrors && _pickupScheduleController.text.isEmpty;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          context.tr('price.estimate.pickupSchedule'),
          style: TextStyle(
            color: appColors.primaryText,
            fontSize: 10,
            letterSpacing: 1.2,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 8),
        InkWell(
          onTap: _pickPickupSchedule,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            decoration: BoxDecoration(
              color: Theme.of(context).colorScheme.surfaceContainerHighest,
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: hasError ? Colors.redAccent : appColors.outline,
                width: 1.2,
              ),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 14,
                    ),
                    child: Row(
                      children: [
                        Icon(
                          Icons.calendar_month_outlined,
                          color: appColors.accent,
                          size: 20,
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Text(
                            _pickupScheduleController.text.isNotEmpty
                                ? _pickupScheduleController.text
                                : context.tr(
                                    'cargo.request.selectPickupDateTime',
                                  ),
                            style: TextStyle(
                              color: _pickupScheduleController.text.isNotEmpty
                                  ? appColors.primaryText
                                  : appColors.secondaryText,
                              fontSize: 15,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 14,
                  ),
                  decoration: BoxDecoration(
                    border: Border(
                      left: BorderSide(color: appColors.outline, width: 1),
                    ),
                  ),
                  child: PopupMenuButton<_PickupCalendarType>(
                    tooltip: context.tr('cargo.request.selectCalendarType'),
                    padding: EdgeInsets.zero,
                    icon: Icon(
                      Icons.arrow_drop_down,
                      color: appColors.accent,
                      size: 24,
                    ),
                    onSelected: _setPickupCalendarType,
                    itemBuilder: (context) => [
                      PopupMenuItem(
                        value: _PickupCalendarType.ethiopian,
                        child: Row(
                          children: [
                            Icon(
                              _pickupCalendarType ==
                                      _PickupCalendarType.ethiopian
                                  ? Icons.radio_button_checked
                                  : Icons.radio_button_off,
                              size: 18,
                              color: appColors.accent,
                            ),
                            const SizedBox(width: 10),
                            Text(context.tr('cargo.request.ethiopianCalendar')),
                          ],
                        ),
                      ),
                      PopupMenuItem(
                        value: _PickupCalendarType.gregorian,
                        child: Row(
                          children: [
                            Icon(
                              _pickupCalendarType ==
                                      _PickupCalendarType.gregorian
                                  ? Icons.radio_button_checked
                                  : Icons.radio_button_off,
                              size: 18,
                              color: appColors.accent,
                            ),
                            const SizedBox(width: 10),
                            Text(context.tr('cargo.request.gregorianCalendar')),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildCargoPhotoCard(int index, _CargoPhotoItem item) {
    final appColors = context.appColors;
    return ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: SizedBox(
        width: 80,
        height: 80,
        child: item.previewBytes != null
            ? Stack(
                fit: StackFit.expand,
                children: [
                  Image.memory(item.previewBytes!, fit: BoxFit.cover),
                  Positioned(
                    top: 2,
                    right: 2,
                    child: GestureDetector(
                      onTap: item.isUploading
                          ? null
                          : () => _removeCargoPhoto(index),
                      child: Container(
                        padding: const EdgeInsets.all(2),
                        decoration: const BoxDecoration(
                          color: Colors.black54,
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.close,
                          size: 14,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
                  if (item.isUploading)
                    Container(
                      color: Colors.black38,
                      child: const Center(
                        child: SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            valueColor: AlwaysStoppedAnimation<Color>(
                              Colors.white,
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              )
            : GestureDetector(
                onTap: () => _replaceCargoPhoto(index),
                child: Container(
                  color: Theme.of(context).colorScheme.surfaceContainerHighest,
                  child: Icon(
                    Icons.add_photo_alternate_outlined,
                    color: appColors.accent,
                    size: 28,
                  ),
                ),
              ),
      ),
    );
  }

  String _sectionSummary(List<String> parts) {
    return parts.where((p) => p.isNotEmpty).join(' · ');
  }

  Widget _buildLocationFields(
    String title,
    _LocationGroupControllers controllers,
  ) {
    final appColors = context.appColors;
    final localizedTitle = _localizedLocationTitle(title);
    final labelPrefix = localizedTitle.toUpperCase();
    final isPickup = title == 'Pickup';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: _buildTextField(
                label: '$labelPrefix ${context.tr('cargo.request.label')}',
                controller: controllers.label,
                hintText: isPickup
                    ? context.tr('cargo.request.pickupLabelHint')
                    : context.tr('cargo.request.destinationLabelHint'),
                prefixIcon: Icons.label_outline,
                showError:
                    _showValidationErrors &&
                    controllers.label.text.trim().isEmpty,
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        _buildTextField(
          label: isPickup
              ? '$labelPrefix ${context.tr('cargo.request.addressLine1')} (Optional)'
              : '$labelPrefix ${context.tr('cargo.request.addressLine1')}',
          controller: controllers.addressLine1,
          hintText: isPickup
              ? context.tr('cargo.request.pickupAddressHint')
              : context.tr('cargo.request.destinationAddressHint'),
          prefixIcon: Icons.home_work_outlined,
          showError:
              !isPickup &&
              _showValidationErrors &&
              controllers.addressLine1.text.trim().isEmpty,
        ),
        const SizedBox(height: 14),
        _buildTextField(
          label:
              '$labelPrefix ${context.tr('cargo.request.addressLine2')} (Optional)',
          controller: controllers.addressLine2,
          hintText: isPickup
              ? context.tr('cargo.request.pickupAddress2Hint')
              : context.tr('cargo.request.destinationAddress2Hint'),
          prefixIcon: Icons.home_outlined,
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: _buildTextField(
                label: '$labelPrefix ${context.tr('cargo.request.city')}',
                controller: controllers.city,
                hintText: context.tr('cargo.request.addisAbabaHint'),
                prefixIcon: Icons.location_city_outlined,
                showError:
                    _showValidationErrors &&
                    controllers.city.text.trim().isEmpty,
                inputFormatters: [
                  FilteringTextInputFormatter.allow(RegExp(r'[a-zA-Z\s]')),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: _buildTextField(
                label: '$labelPrefix ${context.tr('cargo.request.region')}',
                controller: controllers.region,
                hintText: context.tr('cargo.request.addisAbabaHint'),
                prefixIcon: Icons.map_outlined,
                showError:
                    _showValidationErrors &&
                    controllers.region.text.trim().isEmpty,
                inputFormatters: [
                  FilteringTextInputFormatter.allow(RegExp(r'[a-zA-Z\s]')),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 14),
        const SizedBox.shrink(),
        const SizedBox(height: 10),
        SizedBox(
          width: double.infinity,
          child: OutlinedButton.icon(
            onPressed: () => _pickLocation(controllers, title),
            icon: Icon(Icons.map_outlined, color: appColors.accent),
            label: Text(
              context.tr('cargo.request.pickFromMap'),
              style: TextStyle(
                color: appColors.primaryText,
                fontWeight: FontWeight.w700,
              ),
            ),
            style: OutlinedButton.styleFrom(
              side: BorderSide(color: appColors.accent),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
              ),
              padding: const EdgeInsets.symmetric(vertical: 14),
            ),
          ),
        ),
      ],
    );
  }

  String _localizedLocationTitle(String title) {
    if (title == 'Pickup') {
      return context.tr('price.estimate.pickup');
    }
    if (title == 'Destination') {
      return context.tr('delivery.confirmation.destination');
    }
    return title;
  }

  String _localizedTruckTitle(TruckType truck) {
    if (truck.titleKey.isEmpty) return truck.title;
    final localized = context.tr(truck.titleKey);
    return localized.isEmpty || localized == truck.titleKey
        ? truck.title
        : localized;
  }

  String _localizedTruckSubtitle(TruckType truck) {
    if (truck.subtitleKey.isEmpty) return truck.subtitle;
    final localized = context.tr(truck.subtitleKey);
    return localized.isEmpty || localized == truck.subtitleKey
        ? truck.subtitle
        : localized;
  }

  String _formatDateTime(DateTime dateTime) {
    String pad(int value) => value.toString().padLeft(2, '0');
    return '${dateTime.year}-${pad(dateTime.month)}-${pad(dateTime.day)}T${pad(dateTime.hour)}:${pad(dateTime.minute)}';
  }

  String _formatPickupSchedule(DateTime dateTime) {
    if (_pickupCalendarType == _PickupCalendarType.gregorian) {
      return _formatDateTime(dateTime);
    }

    final ethiopian = _gregorianToEthiopian(dateTime);
    final month = ethiopian.month.toString().padLeft(2, '0');
    final day = ethiopian.day.toString().padLeft(2, '0');
    return '$month/$day/${ethiopian.year} ${_formatTime(dateTime)}';
  }

  String _formatTime(DateTime dateTime) {
    String pad(int value) => value.toString().padLeft(2, '0');
    return '${pad(dateTime.hour)}:${pad(dateTime.minute)}';
  }

  _EthiopianDate _gregorianToEthiopian(DateTime dateTime) {
    final newYearStart = _ethiopianNewYearStart(dateTime.year);
    final isOnOrAfterNewYear = !dateTime.isBefore(newYearStart);
    final ethiopianYear = isOnOrAfterNewYear
        ? dateTime.year - 7
        : dateTime.year - 8;
    final yearStart = isOnOrAfterNewYear
        ? newYearStart
        : _ethiopianNewYearStart(dateTime.year - 1);
    final dayOfYear =
        DateTime(
          dateTime.year,
          dateTime.month,
          dateTime.day,
        ).difference(yearStart).inDays +
        1;
    final month = ((dayOfYear - 1) ~/ 30) + 1;
    final day = ((dayOfYear - 1) % 30) + 1;
    return _EthiopianDate(year: ethiopianYear, month: month, day: day);
  }

  DateTime _ethiopianNewYearStart(int gregorianYear) {
    return DateTime(
      gregorianYear,
      9,
      _isGregorianLeapYear(gregorianYear) ? 12 : 11,
    );
  }

  DateTime _ethiopianToGregorian({
    required int year,
    required int month,
    required int day,
  }) {
    final startYear = year + 7;
    final newYearStart = _ethiopianNewYearStart(startYear);
    return newYearStart.add(Duration(days: (month - 1) * 30 + (day - 1)));
  }

  int _daysInEthiopianMonth(int year, int month) {
    if (month == 13) {
      return _isEthiopianLeapYear(year) ? 6 : 5;
    }
    return 30;
  }

  bool _isEthiopianLeapYear(int year) {
    return year % 4 == 3;
  }

  String _ethiopianMonthLabel(int month) {
    const months = [
      'መስከረም', // Meskerem
      'ጥቅምት', // Tikimt
      'ህዳር', // Hidar
      'ታኅሣስ', // Tahsas
      'ጥር', // Tir
      'የካቲት', // Yekatit
      'መጋቢት', // Megabit
      'ሚያዝያ', // Miazia
      'ግንቦት', // Ginbot
      'ሰኔ', // Sene
      'ሐምሌ', // Hamle
      'ነሐሴ', // Nehasse
      'ጳጉሜን', // Pagume
    ];
    return months[month - 1];
  }

  bool _isGregorianLeapYear(int year) {
    return year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
  }
}

class _EthiopianDate {
  final int year;
  final int month;
  final int day;

  const _EthiopianDate({
    required this.year,
    required this.month,
    required this.day,
  });
}

class _CargoPhotoItem {
  Uint8List? previewBytes;
  String? fileName;
  String? uploadedUrl;
  bool isUploading = false;
  String? error;

  void dispose() {
    previewBytes = null;
  }
}

class _LocationGroupControllers {
  final TextEditingController label = TextEditingController();
  final TextEditingController addressLine1 = TextEditingController();
  final TextEditingController addressLine2 = TextEditingController();
  final TextEditingController city = TextEditingController();
  final TextEditingController region = TextEditingController();
  final TextEditingController latitude = TextEditingController();
  final TextEditingController longitude = TextEditingController();

  bool get isComplete =>
      label.text.trim().isNotEmpty &&
      city.text.trim().isNotEmpty &&
      region.text.trim().isNotEmpty &&
      latitude.text.trim().isNotEmpty &&
      longitude.text.trim().isNotEmpty;

  Map<String, dynamic> toJson() {
    final addr1 = addressLine1.text.trim();
    final fallbackAddr = label.text.trim().isNotEmpty
        ? label.text.trim()
        : (city.text.trim().isNotEmpty ? city.text.trim() : 'N/A');

    return {
      'label': label.text.trim(),
      'addressLine1': addr1.isNotEmpty ? addr1 : fallbackAddr,
      'addressLine2': addressLine2.text.trim(),
      'city': city.text.trim(),
      'region': region.text.trim(),
      'country': 'Ethiopia',
      'latitude': double.tryParse(latitude.text.trim()) ?? 0.0,
      'longitude': double.tryParse(longitude.text.trim()) ?? 0.0,
    };
  }

  void dispose() {
    label.dispose();
    addressLine1.dispose();
    addressLine2.dispose();
    city.dispose();
    region.dispose();
    latitude.dispose();
    longitude.dispose();
  }
}
