class EthiopianDate {
  final int year;
  final int month;
  final int day;

  const EthiopianDate({
    required this.year,
    required this.month,
    required this.day,
  });
}

const List<String> ethiopianMonthNamesGegez = [
  'መስከረም',
  'ጥቅምት',
  'ህዳር',
  'ታኅሣስ',
  'ጥር',
  'የካቲት',
  'መጋቢት',
  'ሚያዝያ',
  'ግንቦት',
  'ሰኔ',
  'ሐምሌ',
  'ነሐሴ',
  'ጳጉሜን',
];

const List<String> ethiopianMonthNamesLatin = [
  'Meskerem',
  'Tikimt',
  'Hidar',
  'Tahsas',
  'Tir',
  'Yekatit',
  'Megabit',
  'Miazia',
  'Ginbot',
  'Sene',
  'Hamle',
  'Nehasse',
  'Pagume',
];

EthiopianDate gregorianToEthiopian(DateTime dateTime) {
  final newYearStart = ethiopianNewYearStart(dateTime.year);
  final isOnOrAfterNewYear = !dateTime.isBefore(newYearStart);
  final ethiopianYear = isOnOrAfterNewYear
      ? dateTime.year - 7
      : dateTime.year - 8;
  final yearStart = isOnOrAfterNewYear
      ? newYearStart
      : ethiopianNewYearStart(dateTime.year - 1);
  final dayOfYear =
      DateTime(dateTime.year, dateTime.month, dateTime.day)
          .difference(yearStart)
          .inDays +
      1;
  final month = ((dayOfYear - 1) ~/ 30) + 1;
  final day = ((dayOfYear - 1) % 30) + 1;
  return EthiopianDate(year: ethiopianYear, month: month, day: day);
}

DateTime ethiopianNewYearStart(int gregorianYear) {
  return DateTime(
    gregorianYear,
    9,
    isGregorianLeapYear(gregorianYear) ? 12 : 11,
  );
}

DateTime ethiopianToGregorian({
  required int year,
  required int month,
  required int day,
}) {
  final startYear = year + 7;
  final newYearStart = ethiopianNewYearStart(startYear);
  return newYearStart.add(Duration(days: (month - 1) * 30 + (day - 1)));
}

int daysInEthiopianMonth(int year, int month) {
  if (month == 13) {
    return isEthiopianLeapYear(year) ? 6 : 5;
  }
  return 30;
}

bool isEthiopianLeapYear(int year) {
  return year % 4 == 3;
}

bool isGregorianLeapYear(int year) {
  return year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
}

String ethiopianMonthLabel(int month, [String Function(String key)? tr]) {
  if (tr != null) return tr('ethiopian.month.$month');
  return ethiopianMonthNamesGegez[month - 1];
}

String formatHabeshaTime(DateTime dt) {
  final hour = dt.hour;
  final minute = dt.minute.toString().padLeft(2, '0');
  int habeshaHour = (hour + 6) % 12;
  if (habeshaHour == 0) habeshaHour = 12;
  final period = (hour > 6 && hour <= 18) ? 'ቀን' : 'ምሽት';
  return '$habeshaHour:$minute $period';
}

String formatDualCalendar(DateTime dateTime) {
  final local = dateTime.toLocal();
  const gregorianMonths = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  final gMonth = gregorianMonths[local.month - 1];
  final hour = local.hour > 12
      ? local.hour - 12
      : (local.hour == 0 ? 12 : local.hour);
  final minute = local.minute.toString().padLeft(2, '0');
  final period = local.hour >= 12 ? 'PM' : 'AM';
  final eatTime = '$hour:$minute $period';
  final habeshaTime = formatHabeshaTime(local);
  final gregorian = '$gMonth ${local.day}, ${local.year} at $eatTime EAT ($habeshaTime)';

  final eth = gregorianToEthiopian(local);
  final eMonth = ethiopianMonthLabel(eth.month);
  final ethiopian = '$eMonth ${eth.day}, ${eth.year}';

  return '$gregorian • $ethiopian';
}

String formatDualCalendarDateOnly(DateTime dateTime) {
  final local = dateTime.toLocal();
  const gregorianMonths = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  final gMonth = gregorianMonths[local.month - 1];
  final gregorian = '$gMonth ${local.day}, ${local.year}';

  final eth = gregorianToEthiopian(local);
  final eMonth = ethiopianMonthLabel(eth.month);
  final ethiopian = '$eMonth ${eth.day}, ${eth.year}';

  return '$gregorian • $ethiopian';
}

String formatDualCalendarDateTime(DateTime dateTime) {
  final local = dateTime.toLocal();
  final hour = local.hour > 12
      ? local.hour - 12
      : (local.hour == 0 ? 12 : local.hour);
  final minute = local.minute.toString().padLeft(2, '0');
  final period = local.hour >= 12 ? 'PM' : 'AM';
  final dateOnly = formatDualCalendarDateOnly(local);
  return '$dateOnly • $hour:$minute $period';
}
