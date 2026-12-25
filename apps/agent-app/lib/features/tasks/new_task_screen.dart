import 'package:flutter/material.dart';

import '../../core/localization/app_localizations.dart';
import '../../core/widgets/common.dart';
import '../agent_repository.dart';

/// POST /agents/me/tasks {driverFullName, driverPhone, notes} — register a driver on site.
/// Supply creates the driver account in Identity (the driver gets an SMS start link).
class NewTaskScreen extends StatefulWidget {
  final AgentRepository repo;
  const NewTaskScreen({super.key, required this.repo});

  @override
  State<NewTaskScreen> createState() => _NewTaskScreenState();
}

class _NewTaskScreenState extends State<NewTaskScreen> {
  final _form = GlobalKey<FormState>();
  final _name = TextEditingController();
  final _phone = TextEditingController();
  final _notes = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _name.dispose();
    _phone.dispose();
    _notes.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      final task = await widget.repo.createTask(driverFullName: _name.text, driverPhone: _phone.text, notes: _notes.text);
      if (!mounted) return;
      showInfo(context, context.tr('new_task_created'));
      Navigator.of(context).pop(task);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('tasks_register_driver'))),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(context.tr('new_task_hint')),
            const SizedBox(height: 16),
            TextFormField(
              controller: _name,
              textCapitalization: TextCapitalization.words,
              decoration: InputDecoration(labelText: context.tr('field_driver_name')),
              validator: (v) => (v == null || v.trim().length < 2) ? context.tr('error_required') : null,
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _phone,
              keyboardType: TextInputType.phone,
              decoration: InputDecoration(labelText: context.tr('field_driver_phone'), hintText: '09XXXXXXXX'),
              validator: (v) => (v == null || v.trim().length < 9) ? context.tr('error_phone') : null,
            ),
            const SizedBox(height: 12),
            TextFormField(
              controller: _notes,
              maxLines: 3,
              decoration: InputDecoration(labelText: context.tr('field_notes')),
            ),
            const SizedBox(height: 20),
            FilledButton(onPressed: _busy ? null : _submit, child: Text(context.tr('new_task_submit'))),
          ],
        ),
      ),
    );
  }
}
