import 'package:flutter/material.dart';

import '../../core/localization/app_localizations.dart';
import '../../core/session.dart';
import '../../core/utils.dart';
import '../../core/widgets/common.dart';
import '../agent_repository.dart';

/// Profile summary + start/stop work in territory (POST /agents/me/online | offline).
class DashboardTab extends StatefulWidget {
  final AgentRepository repo;
  final VoidCallback onOpenTasks;
  const DashboardTab({super.key, required this.repo, required this.onOpenTasks});

  @override
  State<DashboardTab> createState() => _DashboardTabState();
}

class _DashboardTabState extends State<DashboardTab> {
  late Future<Map<String, dynamic>> _future = widget.repo.profile();
  bool _toggling = false;

  void _reload() => setState(() => _future = widget.repo.profile());

  Future<void> _toggle(bool online) async {
    setState(() => _toggling = true);
    try {
      if (online) {
        double? lat;
        double? lng;
        try {
          final pos = await currentPosition();
          lat = pos.latitude;
          lng = pos.longitude;
        } catch (e) {
          if (mounted) showInfo(context, '${context.tr('location_unavailable')}: ${errorText(context, e)}');
        }
        await widget.repo.goOnline(lat: lat, lng: lng);
      } else {
        await widget.repo.goOffline();
      }
      _reload();
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _toggling = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = SessionScope.of(context);
    return Scaffold(
      appBar: AppBar(title: Text('${context.tr('home_hello')}, ${session.fullName.split(' ').first}')),
      body: RefreshIndicator(
        onRefresh: () async => _reload(),
        child: FutureBuilder<Map<String, dynamic>>(
          future: _future,
          builder: (context, snap) => AsyncBody<Map<String, dynamic>>(
            snapshot: snap,
            onRetry: _reload,
            builder: (p) {
              final online = p['online'] == true;
              final stats = p['stats'] is Map ? Map<String, dynamic>.from(p['stats'] as Map) : <String, dynamic>{};
              final territories = p['territories'] is List ? p['territories'] as List : const [];
              return ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Card(
                    child: SwitchListTile(
                      title: Text(online ? context.tr('home_online') : context.tr('home_offline'),
                          style: const TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text(context.tr('home_online_hint')),
                      value: online,
                      onChanged: _toggling || p['status'] != 'ACTIVE' ? null : _toggle,
                    ),
                  ),
                  if (p['status'] != 'ACTIVE')
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Row(children: [
                        Text('${context.tr('profile_status')}: '),
                        StatusChip(p['status']?.toString() ?? 'PENDING'),
                      ]),
                    ),
                  const SizedBox(height: 12),
                  Row(children: [
                    Expanded(child: _Stat(label: context.tr('home_open_tasks'), value: '${stats['openTasks'] ?? 0}', onTap: widget.onOpenTasks)),
                    const SizedBox(width: 12),
                    Expanded(child: _Stat(label: context.tr('home_approved'), value: '${stats['approvedTasks'] ?? 0}')),
                  ]),
                  const SizedBox(height: 12),
                  _Stat(label: context.tr('home_commission_total'), value: formatSantim(stats['commissionTotalSantim'] as num?)),
                  SectionTitle(context.tr('home_territories')),
                  if (territories.isEmpty) Text(context.tr('home_no_territory')),
                  for (final t in territories.whereType<Map>())
                    Card(
                      child: ListTile(
                        leading: const Icon(Icons.map_outlined),
                        title: Text(t['name']?.toString() ?? '-'),
                        subtitle: Text([t['city'], t['region']].where((e) => e != null).join(', ')),
                      ),
                    ),
                ],
              );
            },
          ),
        ),
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  final String label;
  final String value;
  final VoidCallback? onTap;
  const _Stat({required this.label, required this.value, this.onTap});

  @override
  Widget build(BuildContext context) => Card(
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(14),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: Theme.of(context).textTheme.bodySmall),
              const SizedBox(height: 6),
              Text(value, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
            ]),
          ),
        ),
      );
}
