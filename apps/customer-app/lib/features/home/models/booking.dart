enum PaymentMethod { mobileMoney, cash, bank }

class Booking {
  final String id;
  final String shipmentId;
  final String pickup;
  final String dropoff;
  final String distance;
  final String estimatedTime;
  final String cargoType;
  final String weight;
  final String loadDescription;
  final String subtotal;
  final String serviceFee;
  final String taxes;
  final String total;
  final String? driverName;
  final String? driverType;
  final PaymentMethod paymentMethod;
  final String? scheduleType;
  final String? pickupSchedule;
  final String? pickupScheduleIso;
  final String? pickupWindowEnd;

  const Booking({
    required this.id,
    this.shipmentId = '',
    required this.pickup,
    required this.dropoff,
    required this.distance,
    required this.estimatedTime,
    required this.cargoType,
    required this.weight,
    required this.loadDescription,
    required this.subtotal,
    required this.serviceFee,
    required this.taxes,
    required this.total,
    this.driverName,
    this.driverType,
    this.paymentMethod = PaymentMethod.mobileMoney,
    this.scheduleType,
    this.pickupSchedule,
    this.pickupScheduleIso,
    this.pickupWindowEnd,
  });

  bool get isScheduled => scheduleType == 'scheduled';

  static const _sentinel = Object();

  Booking copyWith({
    String? shipmentId,
    PaymentMethod? paymentMethod,
    Object? driverName = _sentinel,
    Object? driverType = _sentinel,
    Object? scheduleType = _sentinel,
    Object? pickupSchedule = _sentinel,
    Object? pickupScheduleIso = _sentinel,
    Object? pickupWindowEnd = _sentinel,
  }) {
    return Booking(
      id: id,
      shipmentId: shipmentId ?? this.shipmentId,
      pickup: pickup,
      dropoff: dropoff,
      distance: distance,
      estimatedTime: estimatedTime,
      cargoType: cargoType,
      weight: weight,
      loadDescription: loadDescription,
      subtotal: subtotal,
      serviceFee: serviceFee,
      taxes: taxes,
      total: total,
      driverName: identical(driverName, _sentinel) ? this.driverName : driverName as String?,
      driverType: identical(driverType, _sentinel) ? this.driverType : driverType as String?,
      paymentMethod: paymentMethod ?? this.paymentMethod,
      scheduleType: identical(scheduleType, _sentinel) ? this.scheduleType : scheduleType as String?,
      pickupSchedule: identical(pickupSchedule, _sentinel) ? this.pickupSchedule : pickupSchedule as String?,
      pickupScheduleIso: identical(pickupScheduleIso, _sentinel) ? this.pickupScheduleIso : pickupScheduleIso as String?,
      pickupWindowEnd: identical(pickupWindowEnd, _sentinel) ? this.pickupWindowEnd : pickupWindowEnd as String?,
    );
  }

  factory Booking.fromJson(Map<String, dynamic> json) {
    return Booking(
      id: json['id'] as String? ?? '',
      shipmentId: json['shipmentId'] as String? ?? '',
      pickup: json['pickup'] as String? ?? '',
      dropoff: json['dropoff'] as String? ?? '',
      distance: json['distance'] as String? ?? '',
      estimatedTime: json['estimatedTime'] as String? ?? '',
      cargoType: json['cargoType'] as String? ?? '',
      weight: json['weight'] as String? ?? '',
      loadDescription: json['loadDescription'] as String? ?? '',
      subtotal: json['subtotal'] as String? ?? '',
      serviceFee: json['serviceFee'] as String? ?? '',
      taxes: json['taxes'] as String? ?? '',
      total: json['total'] as String? ?? '',
      driverName: json['driverName'] as String?,
      driverType: json['driverType'] as String?,
      paymentMethod: _parsePaymentMethod(json['paymentMethod']),
      scheduleType: json['scheduleType'] as String?,
      pickupSchedule: json['pickupSchedule'] as String?,
      pickupScheduleIso: json['pickupScheduleIso'] as String?,
      pickupWindowEnd: json['pickupWindowEnd'] as String?,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'shipmentId': shipmentId,
      'pickup': pickup,
      'dropoff': dropoff,
      'distance': distance,
      'estimatedTime': estimatedTime,
      'cargoType': cargoType,
      'weight': weight,
      'loadDescription': loadDescription,
      'subtotal': subtotal,
      'serviceFee': serviceFee,
      'taxes': taxes,
      'total': total,
      'driverName': driverName,
      'driverType': driverType,
      'paymentMethod': paymentMethod.name,
      'scheduleType': scheduleType,
      'pickupSchedule': pickupSchedule,
      'pickupScheduleIso': pickupScheduleIso,
      'pickupWindowEnd': pickupWindowEnd,
    };
  }

  static PaymentMethod _parsePaymentMethod(dynamic value) {
    if (value == null) return PaymentMethod.mobileMoney;
    if (value is PaymentMethod) return value;
    return PaymentMethod.values.firstWhere(
      (m) => m.name == value.toString(),
      orElse: () => PaymentMethod.mobileMoney,
    );
  }
}
