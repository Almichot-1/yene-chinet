/// Named route constants for mobile_driver.
///
/// Single source of truth — every [Navigator.pushNamed] call and every
/// route registration in [main.dart] must reference these constants.
/// Never use inline string literals for route names.
class AppRoutes {
  AppRoutes._();

  static const String onboarding = '/onboarding';
  static const String login = '/login';
  static const String forgotPassword = '/forgot-password';
  static const String signup = '/signup';
  static const String otp = '/otp';
  static const String home = '/home';
  static const String jobRequest = '/job-request';
  static const String pickupConfirmation = '/pickup-confirmation';
  static const String dropoffConfirmation = '/dropoff-confirmation';
  static const String deliveryPendingConfirmation = '/delivery-pending-confirmation';
  static const String tracking = '/tracking';
  static const String settings = '/settings';
  static const String helpCenter = '/help-center';
  static const String support = '/support';
  static const String notifications = '/notifications';
  static const String termsAndPrivacy = '/terms-and-privacy';
  static const String dispute = '/dispute';
  static const String nationalIdOtp = '/national-id-otp';
  static const String nationalIdVerification = '/national-id-verification';
  static const String verification = '/verification';
  static const String vehicleInfo = '/vehicle-info';
  static const String withdraw = '/withdraw';
  static const String withdrawals = '/withdrawals';
}
