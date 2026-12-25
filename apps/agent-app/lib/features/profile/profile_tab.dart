import 'package:flutter/material.dart';

import '../../core/config.dart';
import '../../core/localization/app_localizations.dart';
import '../../core/session.dart';
import '../../core/widgets/common.dart';
import '../agent_repository.dart';

class ProfileTab extends StatefulWidget {
  final AgentRepository repo;
  const ProfileTab({super.key, required this.repo});

  @override
  State<ProfileTab> createState() => _ProfileTabState();
}

class _ProfileTabState extends State<ProfileTab> {
  late Future<List<Map<String, dynamic>>> _cases = widget.repo.myKycCases();

  Future<void> _logout() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(c.tr('profile_logout')),
        content: Text(c.tr('profile_logout_confirm')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(c.tr('common_cancel'))),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(c.tr('profile_logout'))),
        ],
      ),
    );
    if (ok == true && mounted) await SessionScope.read(context).logout();
  }

  @override
  Widget build(BuildContext context) {
    final session = SessionScope.of(context);
    final user = session.user ?? const <String, dynamic>{};
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('nav_profile'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: ListTile(
              leading: const CircleAvatar(child: Icon(Icons.badge_outlined)),
              title: Text(user['fullName']?.toString() ?? '-'),
              subtitle: Text('${user['phone'] ?? ''}\n${context.tr('role_agent')}'),
              isThreeLine: true,
            ),
          ),
          SectionTitle(context.tr('profile_kyc')),
          FutureBuilder<List<Map<String, dynamic>>>(
            future: _cases,
            builder: (context, snap) => AsyncBody<List<Map<String, dynamic>>>(
              snapshot: snap,
              onRetry: () => setState(() => _cases = widget.repo.myKycCases()),
              builder: (cases) => cases.isEmpty
                  ? Text(context.tr('profile_no_kyc'))
                  : Column(
                      children: [
                        for (final c in cases)
                          Card(
                            child: ListTile(
                              title: Text(context.tr('kyc_${c['type']?.toString().toLowerCase() ?? ''}')),
                              trailing: StatusChip(c['status']?.toString() ?? 'SUBMITTED'),
                            ),
                          ),
                      ],
                    ),
            ),
          ),
          SectionTitle(context.tr('profile_app')),
          Card(child: ListTile(leading: const Icon(Icons.cloud_outlined), title: Text(context.tr('profile_server')), subtitle: Text(baseUrl))),
          const SizedBox(height: 16),
          OutlinedButton.icon(onPressed: _logout, icon: const Icon(Icons.logout), label: Text(context.tr('profile_logout'))),
        ],
      ),
    );
  }
}
