import 'package:intl/intl.dart';

String formatDateLabel(DateTime date, [String? locale]) {
  return DateFormat.yMMMd(locale).format(date.toLocal());
}

String formatProofDate(DateTime date, [String? locale]) {
  return DateFormat.yMMMd(locale).add_jm().format(date.toLocal());
}