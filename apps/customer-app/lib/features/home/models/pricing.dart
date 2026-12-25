import '../../../shared/utils/money.dart';

class VehicleCategoryModel {
  final String id;
  final String code;
  final String name;
  final double baseFare;
  final double minimumFare;
  final double perKmRate;
  final double? defaultWeightKg;
  final double? defaultVolumeM3;
  final double? minimumVolumeM3;
  final String minimumVolumeEnforcement;
  final bool isActive;
  final int sortOrder;

  const VehicleCategoryModel({
    required this.id,
    required this.code,
    required this.name,
    required this.baseFare,
    required this.minimumFare,
    required this.perKmRate,
    this.defaultWeightKg,
    this.defaultVolumeM3,
    this.minimumVolumeM3,
    this.minimumVolumeEnforcement = 'BLOCK',
    this.isActive = true,
    this.sortOrder = 0,
  });

  factory VehicleCategoryModel.fromJson(Map<String, dynamic> json) {
    return VehicleCategoryModel(
      id: json['id']?.toString() ?? '',
      code: json['code']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      baseFare: etbField(json, 'baseFare') ?? 0.0,
      minimumFare: etbField(json, 'minimumFare') ?? 0.0,
      perKmRate: etbField(json, 'perKmRate') ?? 0.0,
      defaultWeightKg: (json['defaultWeightKg'] as num?)?.toDouble(),
      defaultVolumeM3: (json['defaultVolumeM3'] as num?)?.toDouble(),
      minimumVolumeM3: (json['minimumVolumeM3'] as num?)?.toDouble(),
      minimumVolumeEnforcement:
          json['minimumVolumeEnforcement']?.toString() ?? 'BLOCK',
      isActive: json['isActive'] ?? true,
      sortOrder: (json['sortOrder'] as num?)?.toInt() ?? 0,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'code': code,
    'name': name,
    'baseFare': baseFare,
    'minimumFare': minimumFare,
    'perKmRate': perKmRate,
    'defaultWeightKg': defaultWeightKg,
    'defaultVolumeM3': defaultVolumeM3,
    'minimumVolumeM3': minimumVolumeM3,
    'minimumVolumeEnforcement': minimumVolumeEnforcement,
    'isActive': isActive,
    'sortOrder': sortOrder,
  };
}

class UnitModel {
  final String id;
  final String code;
  final String name;
  final String symbol;
  final bool allowDecimals;
  final bool isActive;

  const UnitModel({
    required this.id,
    required this.code,
    required this.name,
    required this.symbol,
    this.allowDecimals = true,
    this.isActive = true,
  });

  factory UnitModel.fromJson(Map<String, dynamic> json) {
    return UnitModel(
      id: json['id']?.toString() ?? '',
      code: json['code']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      symbol: json['symbol']?.toString() ?? '',
      allowDecimals: json['allowDecimals'] ?? true,
      isActive: json['isActive'] ?? true,
    );
  }
}

class MaterialUnitLinkModel {
  final String unitId;
  final String unitCode;
  final bool isDefault;
  final double kgPerUnit;
  final double m3PerUnit;

  const MaterialUnitLinkModel({
    required this.unitId,
    required this.unitCode,
    this.isDefault = false,
    required this.kgPerUnit,
    required this.m3PerUnit,
  });

  factory MaterialUnitLinkModel.fromJson(Map<String, dynamic> json) {
    return MaterialUnitLinkModel(
      unitId: json['unitId']?.toString() ?? '',
      unitCode:
          json['unitCode']?.toString() ??
          json['unit']?['code']?.toString() ??
          '',
      isDefault: json['isDefault'] ?? false,
      kgPerUnit: (json['kgPerUnit'] as num?)?.toDouble() ?? 0.0,
      m3PerUnit: (json['m3PerUnit'] as num?)?.toDouble() ?? 0.0,
    );
  }
}

class MaterialCategoryModel {
  final String id;
  final String? parentId;
  final String code;
  final String name;
  final bool isActive;
  final String? defaultUnitId;
  final List<MaterialUnitLinkModel> units;
  final List<MaterialCategoryModel> children;

  const MaterialCategoryModel({
    required this.id,
    this.parentId,
    required this.code,
    required this.name,
    this.isActive = true,
    this.defaultUnitId,
    this.units = const [],
    this.children = const [],
  });

  factory MaterialCategoryModel.fromJson(Map<String, dynamic> json) {
    final rawUnits = (json['units'] as List?) ?? [];
    final rawChildren = (json['children'] as List?) ?? [];

    return MaterialCategoryModel(
      id: json['id']?.toString() ?? '',
      parentId: json['parentId']?.toString(),
      code: json['code']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      isActive: json['isActive'] ?? true,
      defaultUnitId: json['defaultUnitId']?.toString(),
      units: rawUnits
          .whereType<Map>()
          .map(
            (u) => MaterialUnitLinkModel.fromJson(Map<String, dynamic>.from(u)),
          )
          .toList(),
      children: rawChildren
          .whereType<Map>()
          .map(
            (c) => MaterialCategoryModel.fromJson(Map<String, dynamic>.from(c)),
          )
          .toList(),
    );
  }
}

class PricingCatalog {
  final List<VehicleCategoryModel> vehicles;
  final List<MaterialCategoryModel> materials;
  final List<UnitModel> units;

  const PricingCatalog({
    this.vehicles = const [],
    this.materials = const [],
    this.units = const [],
  });

  factory PricingCatalog.fromJson(Map<String, dynamic> json) {
    final rawVehicles = (json['vehicles'] as List?) ?? [];
    final rawMaterials = (json['materials'] as List?) ?? [];
    final rawUnits = (json['units'] as List?) ?? [];

    return PricingCatalog(
      vehicles: rawVehicles
          .whereType<Map>()
          .map(
            (v) => VehicleCategoryModel.fromJson(Map<String, dynamic>.from(v)),
          )
          .toList(),
      materials: rawMaterials
          .whereType<Map>()
          .map(
            (m) => MaterialCategoryModel.fromJson(Map<String, dynamic>.from(m)),
          )
          .toList(),
      units: rawUnits
          .whereType<Map>()
          .map((u) => UnitModel.fromJson(Map<String, dynamic>.from(u)))
          .toList(),
    );
  }
}
