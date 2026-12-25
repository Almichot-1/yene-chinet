import 'package:flutter/material.dart';

import '../../core/localization/app_localizations.dart';
import '../../core/utils.dart';
import '../../core/widgets/common.dart';
import '../agent_repository.dart';
import 'new_task_screen.dart';
import 'task_detail_screen.dart';
import 'task_models.dart';

/// GET /agents/me/tasks — assigned onboarding tasks.
class TaskListTab extends StatefulWidget {
  final AgentRepository repo;
  const TaskListTab({super.key, required this.repo});

  @override
  State<TaskListTab> createState() => _TaskListTabState();
}

class _TaskListTabState extends State<TaskListTab> {
  late Future<List<OnboardingTask>> _future = widget.repo.tasks();
  bool _openOnly = true;

  void _reload() => setState(() => _future = widget.repo.tasks());

  Future<void> _open(OnboardingTask t) async {
    await Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => TaskDetailScreen(repo: widget.repo, taskId: t.id)));
    _reload();
  }

  Future<void> _create() async {
    final created = await Navigator.of(context).push<OnboardingTask>(
      MaterialPageRoute<OnboardingTask>(builder: (_) => NewTaskScreen(repo: widget.repo)),
    );
    _reload();
    if (created != null) await _open(created);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(context.tr('nav_tasks')),
        actions: [
          FilterChip(
            label: Text(context.tr('tasks_open_only')),
            selected: _openOnly,
            onSelected: (v) => setState(() => _openOnly = v),
          ),
          const SizedBox(width: 8),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _create,
        icon: const Icon(Icons.person_add_alt_1),
        label: Text(context.tr('tasks_register_driver')),
      ),
      body: RefreshIndicator(
        onRefresh: () async => _reload(),
        child: FutureBuilder<List<OnboardingTask>>(
          future: _future,
          builder: (context, snap) => AsyncBody<List<OnboardingTask>>(
            snapshot: snap,
            onRetry: _reload,
            builder: (all) {
              final tasks = _openOnly ? all.where((t) => t.isOpen).toList() : all;
              if (tasks.isEmpty) {
                return ListView(children: [
                  const SizedBox(height: 120),
                  Center(child: Text(context.tr('tasks_empty'))),
                ]);
              }
              return ListView.builder(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 96),
                itemCount: tasks.length,
                itemBuilder: (context, i) {
                  final t = tasks[i];
                  return Card(
                    child: ListTile(
                      leading: const CircleAvatar(child: Icon(Icons.local_shipping_outlined)),
                      title: Text(t.driverName ?? context.tr('tasks_unnamed_driver')),
                      subtitle: Text('${shortDate(t.createdAt)} · ${t.visits.length} ${context.tr('tasks_visits')}'),
                      trailing: StatusChip(t.status),
                      onTap: () => _open(t),
                    ),
                  );
                },
              );
            },
          ),
        ),
      ),
    );
  }
}
