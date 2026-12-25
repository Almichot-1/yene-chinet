import 'package:flutter/material.dart';

import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import 'home_screen.dart';
import 'map_screen.dart';
import 'profile_screen.dart';
import 'shipment_history_screen.dart';
import 'shipments_active_screen.dart';

class MainScreen extends StatefulWidget {
  final int initialIndex;
  final ActiveShipmentTab initialActiveTab;
  final HistoryShipmentTab initialHistoryTab;

  const MainScreen({
    super.key, 
    this.initialIndex = 0,
    this.initialActiveTab = ActiveShipmentTab.pending,
    this.initialHistoryTab = HistoryShipmentTab.completed,
  });

  @override
  State<MainScreen> createState() => _MainScreenState();
}

class _MainScreenState extends State<MainScreen> {
  late int _currentIndex;

  late final List<Widget> _pages;

  @override
  void initState() {
    super.initState();
    _currentIndex = widget.initialIndex.clamp(0, 4);
    _pages = [
      const HomeScreen(),
      ShipmentsActiveScreen(initialTab: widget.initialActiveTab),
      const MapScreen(),
      ShipmentHistoryScreen(initialTab: widget.initialHistoryTab),
      const ProfileScreen(),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      body: _pages[_currentIndex],
      bottomNavigationBar: BottomNavigationBar(
        currentIndex: _currentIndex,
        onTap: (index) => setState(() => _currentIndex = index),
        type: BottomNavigationBarType.fixed,
        backgroundColor: appColors.surface,
        selectedItemColor: appColors.accent,
        unselectedItemColor: appColors.secondaryText,
        items: [
          BottomNavigationBarItem(
            icon: const Icon(Icons.home_outlined),
            activeIcon: const Icon(Icons.home),
            label: context.tr('nav.home'),
          ),
          BottomNavigationBarItem(
            icon: const Icon(Icons.local_shipping_outlined),
            activeIcon: const Icon(Icons.local_shipping),
            label: context.tr('nav.shipments'),
          ),
          BottomNavigationBarItem(
            icon: const Icon(Icons.map_outlined),
            activeIcon: const Icon(Icons.map),
            label: context.tr('nav.map'),
          ),
          BottomNavigationBarItem(
            icon: const Icon(Icons.history_outlined),
            activeIcon: const Icon(Icons.history),
            label: context.tr('nav.history'),
          ),
          BottomNavigationBarItem(
            icon: const Icon(Icons.person_outline),
            activeIcon: const Icon(Icons.person),
            label: context.tr('nav.profile'),
          ),
        ],
      ),
    );
  }
}
