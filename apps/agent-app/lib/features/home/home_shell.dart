import 'package:flutter/material.dart';

import '../../core/localization/app_localizations.dart';
import '../../core/session.dart';
import '../agent_repository.dart';
import '../commissions/commissions_tab.dart';
import '../profile/profile_tab.dart';
import '../tasks/task_list_tab.dart';
import 'dashboard_tab.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;
  AgentRepository? _repo;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final session = SessionScope.read(context);
    _repo ??= AgentRepository(session.api, session.storage);
  }

  @override
  Widget build(BuildContext context) {
    final repo = _repo!;
    final tabs = [
      DashboardTab(repo: repo, onOpenTasks: () => setState(() => _index = 1)),
      TaskListTab(repo: repo),
      CommissionsTab(repo: repo),
      ProfileTab(repo: repo),
    ];
    return Scaffold(
      body: IndexedStack(index: _index, children: tabs),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home), label: context.tr('nav_home')),
          NavigationDestination(icon: const Icon(Icons.assignment_outlined), selectedIcon: const Icon(Icons.assignment), label: context.tr('nav_tasks')),
          NavigationDestination(icon: const Icon(Icons.payments_outlined), selectedIcon: const Icon(Icons.payments), label: context.tr('nav_commissions')),
          NavigationDestination(icon: const Icon(Icons.person_outline), selectedIcon: const Icon(Icons.person), label: context.tr('nav_profile')),
        ],
      ),
    );
  }
}
