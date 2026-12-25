import 'package:flutter/material.dart';

import '../../core/api_client.dart';
import '../../core/localization/app_localizations.dart';
import '../../core/utils.dart';
import '../../core/widgets/common.dart';
import '../agent_repository.dart';
import '../tasks/task_models.dart';
import 'withdraw_screen.dart';

/// GET /agents/me/commissions (paged) + wallet balance from GET /wallet/me.
class CommissionsTab extends StatefulWidget {
  final AgentRepository repo;
  const CommissionsTab({super.key, required this.repo});

  @override
  State<CommissionsTab> createState() => _CommissionsTabState();
}

class _CommissionsData {
  final Paged<Commission> page;
  final Map<String, dynamic>? wallet;
  const _CommissionsData(this.page, this.wallet);
}

class _CommissionsTabState extends State<CommissionsTab> {
  late Future<_CommissionsData> _future = _load();

  Future<_CommissionsData> _load() async {
    final results = await Future.wait<Object?>([widget.repo.commissions(), widget.repo.wallet()]);
    return _CommissionsData(results[0] as Paged<Commission>, results[1] as Map<String, dynamic>?);
  }

  void _reload() => setState(() => _future = _load());

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('nav_commissions'))),
      body: RefreshIndicator(
        onRefresh: () async => _reload(),
        child: FutureBuilder<_CommissionsData>(
          future: _future,
          builder: (context, snap) => AsyncBody<_CommissionsData>(
            snapshot: snap,
            onRetry: _reload,
            builder: (d) {
              final wallet = d.wallet;
              final available = (wallet?['availableSantim'] ?? wallet?['balanceSantim']) as num?;
              return ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(context.tr('wallet_available'), style: Theme.of(context).textTheme.bodySmall),
                        const SizedBox(height: 6),
                        Text(wallet == null ? '-' : formatSantim(available),
                            style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w700)),
                        if (wallet != null && (wallet['heldSantim'] as num? ?? 0) > 0)
                          Text('${context.tr('wallet_held')}: ${formatSantim(wallet['heldSantim'] as num?)}'),
                        const SizedBox(height: 12),
                        FilledButton.icon(
                          icon: const Icon(Icons.account_balance_wallet_outlined),
                          label: Text(context.tr('withdraw_title')),
                          onPressed: () async {
                            final done = await Navigator.of(context).push<bool>(MaterialPageRoute<bool>(
                              builder: (_) => WithdrawScreen(repo: widget.repo, availableSantim: available?.toInt()),
                            ));
                            if (done == true) _reload();
                          },
                        ),
                      ]),
                    ),
                  ),
                  SectionTitle(context.tr('commissions_history')),
                  if (d.page.items.isEmpty) Text(context.tr('commissions_empty')),
                  for (final c in d.page.items)
                    Card(
                      child: ListTile(
                        leading: const Icon(Icons.verified_user_outlined),
                        title: Text(formatSantim(c.amountSantim, currency: c.currency)),
                        subtitle: Text('${context.tr('commission_driver')}: ${c.driverId.length > 8 ? c.driverId.substring(0, 8) : c.driverId}\n${shortDate(c.createdAt)}'),
                        isThreeLine: true,
                        trailing: StatusChip(c.status),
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
