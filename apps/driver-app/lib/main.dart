import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'core/api_client.dart';
import 'core/app_routes.dart';
import 'core/firebase_messaging_service.dart';
import 'core/providers.dart';
import 'core/secure_token_storage.dart';
import 'core/widgets/offline_banner.dart';
import 'core/theme/app_theme.dart';
import 'core/localization/app_localizations.dart';
import 'core/localization/fallback_localizations.dart';
import 'providers/socket_provider.dart';
import 'features/auth/presentation/screens/onboarding_page_view.dart';
import 'features/auth/presentation/screens/login_screen.dart';
import 'features/auth/presentation/screens/forgot_password_screen.dart';
import 'features/auth/presentation/screens/signup_screen.dart';
import 'features/auth/presentation/screens/otp_verification_screen.dart';
import 'features/auth/providers/auth_provider.dart';
import 'features/auth/providers/onboarding_controller.dart';
import 'features/home/providers/app_preferences_provider.dart';
import 'features/home/providers/notification_provider.dart';
import 'features/home/providers/job_provider.dart';
import 'features/home/providers/earnings_provider.dart';
import 'features/home/providers/home_navigation_provider.dart';
import 'features/home/presentation/screens/home_screen.dart';
import 'features/home/presentation/screens/job_request_screen.dart';
import 'features/home/presentation/screens/help_center_screen.dart';
import 'features/home/presentation/screens/pickup_confirmation_screen.dart';
import 'features/home/presentation/screens/dropoff_confirmation_screen.dart';
import 'features/home/presentation/screens/delivery_pending_confirmation_screen.dart';
import 'features/home/presentation/screens/tracking_screen.dart';
import 'features/home/presentation/screens/settings_screen.dart';
import 'features/home/presentation/screens/support_screen.dart';
import 'features/home/presentation/screens/national_id_otp_screen.dart';
import 'features/home/presentation/screens/national_id_verification_screen.dart';
import 'features/home/presentation/screens/notifications_screen.dart';
import 'features/home/presentation/screens/terms_and_privacy_screen.dart';

import 'core/providers/gps_broadcast_provider.dart';
import 'features/home/providers/trip_provider.dart';
import 'features/home/presentation/screens/verification_screen.dart';
import 'features/home/presentation/screens/vehicle_info_screen.dart';
import 'features/home/presentation/screens/withdraw_screen.dart';
import 'features/home/presentation/screens/withdrawals_screen.dart';
import 'features/disputes/presentation/screens/dispute_page.dart';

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
          AndroidFlutterLocalNotificationsPlugin>()
      ?.createNotificationChannel(channel);

  const androidSettings =
      AndroidInitializationSettings('@mipmap/ic_launcher');
  const initializationSettings = InitializationSettings(
    android: androidSettings,
  );

  await flutterLocalNotificationsPlugin.initialize(initializationSettings);
}

const _allowedRoutes = <String>{
  AppRoutes.home,
  AppRoutes.tracking,
  AppRoutes.jobRequest,
  AppRoutes.notifications,
  AppRoutes.settings,
  AppRoutes.support,
  AppRoutes.dispute,
  AppRoutes.deliveryPendingConfirmation,
};

void main() {
  if (kReleaseMode) {
    debugPrint = (String? message, {int? wrapWidth}) {};
  }

  FlutterError.onError = (FlutterErrorDetails details) {
    FlutterError.presentError(details);
  };

  runZonedGuarded(
    () async {
      WidgetsFlutterBinding.ensureInitialized();

      try {
        try {
          await Firebase.initializeApp();
        } catch (e) {
          if (kDebugMode) debugPrint('Firebase init error: $e');
        }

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

        final prefs = await SharedPreferences.getInstance();
        final secureStorage = SecureTokenStorage();
        await secureStorage.init();

        runApp(
          ProviderScope(
            overrides: [
              sharedPreferencesProvider.overrideWithValue(prefs),
              authSessionProvider.overrideWithValue(secureStorage),
            ],
            child: const _AppLifecycleObserver(child: MyApp()),
          ),
        );

        _wireFcmHandlers();
      } catch (e, stackTrace) {
        if (kDebugMode) debugPrint('Startup error: $e\n$stackTrace');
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
      }
    },
    (error, stackTrace) {
      if (kDebugMode) {
        debugPrint('Zone error: $error');
        debugPrint('$stackTrace');
      }
    },
  );
}

void _wireFcmHandlers() {
  WidgetsBinding.instance.addPostFrameCallback((_) {
    final context = navigatorKey.currentContext;
    if (context == null) return;

    FirebaseMessagingService.onForegroundMessage((message) {
      final title = message.notification?.title ?? '';
      final body = message.notification?.body ?? '';
      final type = message.data['type'];
      if (kDebugMode) debugPrint('FCM foreground message: $title, type: $type');

      if (type == 'new_offer') {
        final container = ProviderScope.containerOf(context, listen: false);
        container.invalidate(availableJobsProvider);
        container.invalidate(earningsSummaryProvider);
      }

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
            onPressed: () {
              if (type == 'new_offer') {
                final container = ProviderScope.containerOf(context, listen: false);
                container.read(homeNavigationProvider.notifier).setIndex(1);
                navigatorKey.currentState?.pushNamedAndRemoveUntil(AppRoutes.home, (route) => false);
              } else {
                navigatorKey.currentState?.pushNamed(AppRoutes.notifications);
              }
            },
          ),
        ),
      );
      try {
        ProviderScope.containerOf(context).invalidate(unreadCountProvider);
      } catch (_) {}
    });
  });

  FirebaseMessagingService.onNotificationTap((message) {
    final data = message.data;
    final type = data['type'];
    final route = data['route'] ?? AppRoutes.notifications;

    if (type == 'new_offer') {
      final context = navigatorKey.currentContext;
      if (context != null) {
        final container = ProviderScope.containerOf(context, listen: false);
        container.invalidate(availableJobsProvider);
        // Also invalidate just in case it's watched by jobsByStatusProvider
        container.invalidate(jobsByStatusProvider);
        container.read(homeNavigationProvider.notifier).setIndex(1);
        navigatorKey.currentState?.pushNamedAndRemoveUntil(AppRoutes.home, (r) => false);
      }
      return;
    }

    if (_allowedRoutes.contains(route)) {
      final arguments = <String, dynamic>{};
      if (data['tripId'] != null) arguments['tripId'] = data['tripId'];
      navigatorKey.currentState?.pushNamed(
        route,
        arguments: arguments.isNotEmpty ? arguments : null,
      );
    } else {
      navigatorKey.currentState?.pushNamed(AppRoutes.notifications);
    }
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
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final container = ProviderScope.containerOf(context);
      final authState = container.read(authProvider);
      if (authState.status == AuthStatus.authenticated) {
        container.read(gpsBroadcastProvider.notifier).startBroadcast();
        // Eagerly restore the active trip so GPS payloads always include
        // tripId from the very first position fix. Without this, the customer
        // sees no driver marker until the driver manually opens TrackingScreen.
        container
            .read(activeTripsProvider.future)
            .then((trips) {
              const liveTripStatuses = {
                'assigned',
                'driver_arriving',
                'arrived_at_pickup',
                'cargo_picked',
                'in_transit',
                'arrived_at_dropoff',
              };
              final inProgress = trips
                  .where((t) => liveTripStatuses.contains(t.status))
                  .toList();
              if (inProgress.isNotEmpty) {
                final trip = inProgress.first;
                container
                    .read(gpsBroadcastProvider.notifier)
                    .bindTrip(tripId: trip.id, status: trip.status);
                container.read(activeTripProvider.notifier).loadTrip(trip.id);
              }
            })
            .catchError((_) {});
      }
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    FirebaseMessagingService.dispose();
    try {
      ProviderScope.containerOf(
        context,
      ).read(gpsBroadcastProvider.notifier).stopBroadcast();
    } catch (_) {}
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused) {
      final container = ProviderScope.containerOf(context);
      container.read(socketProvider.notifier).disconnect();
      container.read(gpsBroadcastProvider.notifier).stopBroadcast();
    } else if (state == AppLifecycleState.resumed) {
      final container = ProviderScope.containerOf(context);
      final authState = container.read(authProvider);
      if (authState.status == AuthStatus.authenticated) {
        final userId = authState.userId;
        if (userId != null) {
          container.read(authProvider.notifier).getValidAccessToken().then((
            token,
          ) {
            if (token != null) {
              container.read(socketProvider.notifier).connect(
                userId: userId,
                token: token,
                tokenProvider: () => container
                    .read(authProvider.notifier)
                    .getValidAccessToken(),
              );
            }
            container.read(gpsBroadcastProvider.notifier).startBroadcast();
          });
        } else {
          container.read(gpsBroadcastProvider.notifier).startBroadcast();
        }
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
    final onboardingCompleted = ref.watch(onboardingProvider);
    final appPreferences = ref.watch(appPreferencesProvider);

    return MaterialApp(
      title: 'Yene Chinet Driver',
      navigatorKey: navigatorKey,
      debugShowCheckedModeBanner: false,
      themeMode: appPreferences.themeMode,
      theme: AppTheme.lightTheme,
      darkTheme: AppTheme.darkTheme,
      locale: Locale(appPreferences.languageCode),
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: const [
        AppLocalizations.delegate,
        FallbackMaterialLocalizationsDelegate(),
        FallbackCupertinoLocalizationsDelegate(),
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: onboardingCompleted
          ? const LoginScreen()
          : const OnboardingPageView(),
      builder: (context, child) {
        return Column(
          children: [
            const OfflineBanner(),
            Expanded(child: child ?? const SizedBox.shrink()),
          ],
        );
      },
      routes: {
        AppRoutes.onboarding: (context) => const OnboardingPageView(),
        AppRoutes.login: (context) => const LoginScreen(),
        AppRoutes.forgotPassword: (context) => const ForgotPasswordScreen(),
        AppRoutes.signup: (context) => const SignupScreen(),
        AppRoutes.otp: (context) {
          final phoneNumber =
              ModalRoute.of(context)?.settings.arguments as String?;
          return OtpVerificationScreen(phoneNumber: phoneNumber);
        },
        AppRoutes.home: (context) => const HomeScreen(),
        AppRoutes.jobRequest: (context) {
          final args =
              ModalRoute.of(context)?.settings.arguments
                  as Map<String, dynamic>?;
          return JobRequestScreen(
            offerId: args?['offerId'] as String?,
            tripId: args?['tripId'] as String?,
          );
        },
        AppRoutes.pickupConfirmation: (context) =>
            const PickupConfirmationScreen(),
        AppRoutes.dropoffConfirmation: (context) =>
            const DropoffConfirmationScreen(),
        AppRoutes.deliveryPendingConfirmation: (context) =>
            const DeliveryPendingConfirmationScreen(),
        AppRoutes.tracking: (context) {
          final args =
              ModalRoute.of(context)?.settings.arguments
                  as Map<String, dynamic>?;
          return TrackingScreen(tripId: args?['tripId'] as String?);
        },
        AppRoutes.settings: (context) => const SettingsScreen(),
        AppRoutes.helpCenter: (context) => const HelpCenterScreen(),
        AppRoutes.support: (context) => const SupportScreen(),
        AppRoutes.notifications: (context) => const NotificationsScreen(),
        AppRoutes.termsAndPrivacy: (context) => const TermsAndPrivacyScreen(),
        AppRoutes.dispute: (context) {
          // A trip id argument locks the form to that trip; without one the page
          // opens the trip picker (Settings entry point).
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is String) return DisputePage(tripId: args);
          return const DisputePage();
        },
        AppRoutes.nationalIdOtp: (context) {
          final nationalId =
              ModalRoute.of(context)?.settings.arguments as String? ?? '';
          return NationalIdOtpScreen(nationalId: nationalId);
        },
        AppRoutes.nationalIdVerification: (context) =>
            const NationalIdVerificationScreen(),
        AppRoutes.verification: (context) => const VerificationScreen(),
        AppRoutes.vehicleInfo: (context) => VehicleInfoScreen(),
        AppRoutes.withdrawals: (context) => const WithdrawalsScreen(),
        AppRoutes.withdraw: (context) {
          final args = ModalRoute.of(context)?.settings.arguments;
          if (args is Map<String, dynamic>) {
            return WithdrawScreen(
              availableBalance:
                  (args['availableBalance'] as num?)?.toDouble() ?? 0,
              pendingWithdrawalTotal:
                  (args['pendingWithdrawalTotal'] as num?)?.toDouble() ?? 0,
            );
          }
          final balance = (args is double) ? args : 0.0;
          return WithdrawScreen(availableBalance: balance);
        },
      },
    );
  }
}
