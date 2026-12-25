import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'core/firebase_messaging_service.dart';
import 'core/localization/app_localizations.dart';
import 'core/localization/fallback_localizations.dart';
import 'core/localization/locale_provider.dart';
import 'core/secure_token_storage.dart';
import 'core/theme/app_theme.dart';
import 'core/theme/theme_provider.dart';
import 'core/widgets/offline_banner.dart';
import 'providers/socket_provider.dart';
import 'features/auth/presentation/screens/forgot_password_screen.dart';
import 'features/auth/presentation/screens/login_screen.dart';
import 'features/auth/presentation/screens/onboarding_page_view.dart';
import 'features/auth/presentation/screens/otp_verification_screen.dart';
import 'features/auth/presentation/screens/reset_password_screen.dart';
import 'features/auth/presentation/screens/signup_screen.dart';
import 'features/auth/providers/auth_provider.dart';
import 'features/auth/providers/onboarding_controller.dart';
import 'features/home/models/booking.dart';
import 'features/home/models/shipment.dart';
import 'features/home/providers/notification_provider.dart';
import 'features/home/presentation/screens/active_trip_screen.dart';
import 'features/home/presentation/screens/cargo_request_screen.dart';
import 'features/home/presentation/screens/contact_support_screen.dart';
import 'features/home/presentation/screens/driver_matching_screen.dart';
import 'features/home/presentation/screens/main_screen.dart';
import 'features/home/presentation/screens/notifications_screen.dart';
import 'features/home/presentation/screens/payment_service_screen.dart';
import 'features/home/presentation/screens/payment_success_screen.dart';
import 'features/home/presentation/screens/price_estimation_screen.dart';
import 'features/home/presentation/screens/profile_screen.dart';
import 'features/home/presentation/screens/rating_screen.dart';
import 'features/home/presentation/screens/shipment_history_detail_screen.dart';
import 'features/home/presentation/screens/settings_screen.dart';
import 'features/home/presentation/screens/support_screen.dart';
import 'features/home/presentation/screens/terms_and_privacy_screen.dart';
import 'features/disputes/presentation/screens/dispute_page.dart';

void main() {
  if (kReleaseMode) {
    debugPrint = (String? message, {int? wrapWidth}) {};
  }
  WidgetsFlutterBinding.ensureInitialized();

  Future<void> bootstrap() async {
    // Fast local init only — avoids blocking the native splash while loading
    // Firebase/FCM/notifications (Sprint 4b T2 slow-splash fix).
    final sharedPreferences = await SharedPreferences.getInstance();
    final secureStorage = SecureTokenStorage();
    await secureStorage.init();

    runApp(
      ProviderScope(
        overrides: [
          sharedPreferencesProvider.overrideWithValue(sharedPreferences),
          tokenStorageProvider.overrideWithValue(secureStorage),
        ],
        child: const _AppLifecycleObserver(child: MyApp()),
      ),
    );
    _appStarted = true;

    // Heavy platform services start after the first frame so the UI appears
    // immediately; FCM-dependent features gate on FirebaseMessagingService.ready.
    unawaited(_initializeBackgroundServices());
  }

  FlutterError.onError = (FlutterErrorDetails details) {
    if (_appStarted || _errorScreenShown) {
      if (kDebugMode) debugPrint('FlutterError: ${details.exception}');
      return;
    }
    _errorScreenShown = true;
    runApp(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Text('Something went wrong. The app could not start.'),
            ),
          ),
        ),
      ),
    );
  };

  bootstrap().catchError((Object error, StackTrace stack) {
    if (kDebugMode) debugPrint('Startup error: $error\n$stack');
    if (_errorScreenShown) return;
    _errorScreenShown = true;
    runApp(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Text('Something went wrong. Please try again.'),
            ),
          ),
        ),
      ),
    );
  });
}

/// Heavy platform services that must not block the first frame. Firebase/FCM
/// and local notifications start in the background; FCM-dependent features
/// gate on [FirebaseMessagingService.ready].
Future<void> _initializeBackgroundServices() async {
  try {
    await FirebaseMessagingService.init();
  } catch (e) {
    if (kDebugMode) debugPrint('FCM init warning: $e');
  }

  try {
    await _initLocalNotifications();
  } catch (e) {
    if (kDebugMode) debugPrint('Local notifications init warning: $e');
  }

  try {
    _wireFcmHandlers();
  } catch (e) {
    if (kDebugMode) debugPrint('FCM handler wiring warning: $e');
  }
}

bool _appStarted = false;
bool _errorScreenShown = false;

final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();

const _highImportanceChannelId = 'high_importance_channel';

final FlutterLocalNotificationsPlugin flutterLocalNotificationsPlugin =
    FlutterLocalNotificationsPlugin();

Future<void> _initLocalNotifications() async {
  const channel = AndroidNotificationChannel(
    _highImportanceChannelId,
    'High Importance Notifications',
    description: 'Used for important notifications when the app is open.',
    importance: Importance.max,
  );

  await flutterLocalNotificationsPlugin
      .resolvePlatformSpecificImplementation<
        AndroidFlutterLocalNotificationsPlugin
      >()
      ?.createNotificationChannel(channel);

  const androidSettings = AndroidInitializationSettings('@mipmap/ic_launcher');
  const initializationSettings = InitializationSettings(
    android: androidSettings,
  );

  await flutterLocalNotificationsPlugin.initialize(initializationSettings);
}

void _wireFcmHandlers() {
  WidgetsBinding.instance.addPostFrameCallback((_) {
    final context = navigatorKey.currentContext;
    if (context == null) return;

    FirebaseMessagingService.onForegroundMessage((message) {
      final title = message.notification?.title ?? '';
      final body = message.notification?.body ?? '';
      if (kDebugMode) debugPrint('FCM foreground message: $title');
      flutterLocalNotificationsPlugin.show(
        message.hashCode,
        title,
        body,
        const NotificationDetails(
          android: AndroidNotificationDetails(
            _highImportanceChannelId,
            'High Importance Notifications',
            icon: '@mipmap/ic_launcher',
            importance: Importance.max,
            priority: Priority.high,
          ),
        ),
      );
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('$title\n$body'),
          action: SnackBarAction(
            label: 'View',
            onPressed: () =>
                navigatorKey.currentState?.pushNamed('/notifications'),
          ),
        ),
      );
      try {
        ProviderScope.containerOf(context).invalidate(unreadCountProvider);
      } catch (_) {}
    });
  });

  FirebaseMessagingService.onNotificationTap((message) {
    navigatorKey.currentState?.pushNamed('/notifications');
  });
}

class _AppLifecycleObserver extends StatefulWidget {
  final Widget child;
  const _AppLifecycleObserver({required this.child});

  @override
  State<_AppLifecycleObserver> createState() => _AppLifecycleObserverState();
}

class _AppLifecycleObserverState extends State<_AppLifecycleObserver>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    FirebaseMessagingService.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused) {
      final container = ProviderScope.containerOf(context);
      container.read(socketProvider.notifier).disconnect();
    } else if (state == AppLifecycleState.resumed) {
      final container = ProviderScope.containerOf(context);
      final authState = container.read(authProvider);
      if (authState.isAuthenticated) {
        container.read(authProvider.notifier).getValidAccessToken().then((
          token,
        ) {
          if (token != null) {
            container
                .read(socketProvider.notifier)
                .connect(
                  token: token,
                  tokenProvider: () => container
                      .read(authProvider.notifier)
                      .getValidAccessToken(),
                );
          }
        });
        container.invalidate(unreadCountProvider);
      }
    }
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class MyApp extends ConsumerWidget {
  const MyApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isDark = ref.watch(themeProvider);
    final locale = ref.watch(localeProvider);

    return MaterialApp(
      title: 'Yene Chinet Customer',
      navigatorKey: navigatorKey,
      onGenerateTitle: (context) => context.tr('app.title'),
      debugShowCheckedModeBanner: false,
      locale: locale,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: const [
        AppLocalizations.delegate,
        FallbackMaterialLocalizationsDelegate(),
        FallbackCupertinoLocalizationsDelegate(),
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ],
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      themeMode: isDark ? ThemeMode.dark : ThemeMode.light,
      builder: (context, child) {
        return Column(
          children: [
            const OfflineBanner(),
            Expanded(child: child ?? const SizedBox.shrink()),
          ],
        );
      },
      home: const AppStartGate(),
      routes: {
        '/onboarding': (context) => const OnboardingPageView(),
        '/login': (context) => const LoginScreen(),
        '/signup': (context) => const SignupScreen(),
        '/otp': (context) => const OtpVerificationScreen(),
        '/forgot_password': (context) => const ForgotPasswordScreen(),
        '/reset_password': (context) => const ResetPasswordScreen(),
        '/home': (context) => const MainScreen(),
        '/cargo_request': (context) => const CargoRequestScreen(),
        '/price_estimation': (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          return PriceEstimationScreen(
            requestData: args is Map<String, dynamic> ? args : null,
          );
        },
        '/driver_matching': (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is! Booking) {
            return const MainScreen();
          }
          return DriverMatchingScreen(booking: args);
        },
        '/active_trip': (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is Shipment) {
            return ActiveTripScreen(shipment: args);
          }
          if (args is Map<String, dynamic>) {
            final shipmentId =
                (args['shipmentId'] ?? args['freightRequestId'] ?? '')
                    as String;
            final tripId = args['tripId'] as String?;
            return ActiveTripScreen(
              shipment: Shipment(
                id: shipmentId,
                tripId: tripId,
                origin: '',
                destination: '',
                status: '',
                date: DateTime.now(),
                driverName: '',
                truckType: '',
                amount: '',
              ),
            );
          }
          if (args is String) {
            return ActiveTripScreen(
              shipment: Shipment(
                id: args,
                origin: '',
                destination: '',
                status: '',
                date: DateTime.now(),
                driverName: '',
                truckType: '',
                amount: '',
              ),
            );
          }
          return const MainScreen();
        },
        '/payment': (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is! Booking) {
            return const MainScreen();
          }
          return PaymentServiceScreen(booking: args);
        },
        '/payment_success': (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is! Booking) {
            return const MainScreen();
          }
          return PaymentSuccessScreen(booking: args);
        },
        '/profile': (context) => const ProfileScreen(),
        '/history_detail': (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is Shipment) {
            return ShipmentHistoryDetailScreen(shipment: args);
          }
          return const MainScreen();
        },
        '/rating': (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is Shipment) {
            return RatingScreen(shipment: args);
          }
          return RatingScreen(
            shipment: Shipment(
              id: '',
              origin: '',
              destination: '',
              status: '',
              date: DateTime.now(),
              driverName: '',
              truckType: '',
              amount: '',
            ),
          );
        },
        '/settings': (context) => const SettingsScreen(),
        '/dispute': (context) {
          // A shipment argument locks the form to that trip; without one the
          // page opens the trip picker (Settings entry point).
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is Shipment) return DisputePage(shipment: args);
          return const DisputePage();
        },
        '/terms_policy': (context) => const TermsAndPrivacyScreen(),
        '/support': (context) => const SupportScreen(),
        '/contact_support': (context) => const ContactSupportScreen(),
        '/notifications': (context) => const NotificationsScreen(),
      },
    );
  }
}

class AppStartGate extends ConsumerWidget {
  const AppStartGate({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(onboardingProvider)) {
      return Theme(
        data: AppTheme.lightTheme,
        child: const OnboardingPageView(),
      );
    }

    return const MainScreen();
  }
}
