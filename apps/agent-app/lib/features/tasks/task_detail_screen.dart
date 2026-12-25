import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../../core/api_client.dart';
import '../../core/localization/app_localizations.dart';
import '../../core/theme/brand_colors.dart';
import '../../core/utils.dart';
import '../../core/widgets/common.dart';
import '../agent_repository.dart';
import 'task_models.dart';
import 'vehicle_form_screen.dart';

class _TaskDetail {
  final OnboardingTask task;
  final List<String> uploadedTypes;
  const _TaskDetail(this.task, this.uploadedTypes);
}

/// Accept → field visit (GPS) → documents (pre-signed upload) → vehicle → submit KYC.
class TaskDetailScreen extends StatefulWidget {
  final AgentRepository repo;
  final String taskId;
  const TaskDetailScreen({super.key, required this.repo, required this.taskId});

  @override
  State<TaskDetailScreen> createState() => _TaskDetailScreenState();
}

class _TaskDetailScreenState extends State<TaskDetailScreen> {
  late Future<_TaskDetail> _future = _load();
  final _picker = ImagePicker();
  String? _busyAction;

  Future<_TaskDetail> _load() async {
    final task = await widget.repo.task(widget.taskId);
    if (task == null) throw const ApiException(status: 404, code: 'TASK_NOT_FOUND', message: 'Task not found');
    return _TaskDetail(task, await widget.repo.uploadedTypes(widget.taskId));
  }

  void _reload() => setState(() => _future = _load());

  Future<void> _run(String action, Future<void> Function() body, {String? successKey}) async {
    setState(() => _busyAction = action);
    try {
      await body();
      if (mounted && successKey != null) showInfo(context, context.tr(successKey));
      _reload();
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busyAction = null);
    }
  }

  Future<void> _accept() => _run('accept', () => widget.repo.accept(widget.taskId), successKey: 'task_accepted');

  Future<void> _visit() async {
    final notes = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text(c.tr('visit_title')),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(c.tr('visit_hint')),
          const SizedBox(height: 12),
          TextField(controller: notes, maxLines: 3, decoration: InputDecoration(labelText: c.tr('field_notes'))),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: Text(c.tr('common_cancel'))),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: Text(c.tr('visit_record'))),
        ],
      ),
    );
    final text = notes.text;
    notes.dispose();
    if (ok != true) return;
    await _run('visit', () async {
      final pos = await currentPosition();
      await widget.repo.recordVisit(widget.taskId, lat: pos.latitude, lng: pos.longitude, notes: text);
    }, successKey: 'visit_saved');
  }

  Future<void> _upload(String type) async {
    final side = await _chooseSide(type);
    if (side == null || !mounted) return;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      builder: (c) => SafeArea(
        child: Wrap(children: [
          ListTile(leading: const Icon(Icons.photo_camera_outlined), title: Text(c.tr('upload_camera')), onTap: () => Navigator.pop(c, ImageSource.camera)),
          ListTile(leading: const Icon(Icons.photo_library_outlined), title: Text(c.tr('upload_gallery')), onTap: () => Navigator.pop(c, ImageSource.gallery)),
        ]),
      ),
    );
    if (source == null) return;
    final file = await _picker.pickImage(source: source, imageQuality: 80, maxWidth: 2000);
    if (file == null) return;
    await _run('upload:$type', () async {
      final bytes = await file.readAsBytes();
      await widget.repo.uploadDocument(
        widget.taskId,
        type: type,
        side: side,
        bytes: bytes,
        contentType: contentTypeFor(file.name),
      );
    }, successKey: 'upload_done');
  }

  /// Identity and licence have a front and a back; other documents are one page.
  Future<String?> _chooseSide(String type) async {
    if (type != 'NATIONAL_ID' && type != 'DRIVER_LICENSE') return 'SINGLE';
    return showModalBottomSheet<String>(
      context: context,
      builder: (c) => SafeArea(
        child: Wrap(children: [
          ListTile(title: Text(c.tr('side_front')), onTap: () => Navigator.pop(c, 'FRONT')),
          ListTile(title: Text(c.tr('side_back')), onTap: () => Navigator.pop(c, 'BACK')),
        ]),
      ),
    );
  }

  Future<void> _vehicle() async {
    final saved = await Navigator.of(context).push<bool>(
      MaterialPageRoute<bool>(builder: (_) => VehicleFormScreen(repo: widget.repo, taskId: widget.taskId)),
    );
    if (saved == true) _reload();
  }

  Future<void> _submit(List<String> uploaded) async {
    final missing = missingDocs(uploaded);
    if (missing.isNotEmpty) {
      final proceed = await showDialog<bool>(
        context: context,
        builder: (c) => AlertDialog(
          title: Text(c.tr('submit_missing_title')),
          content: Text('${c.tr('submit_missing_body')}\n\n${missing.map((m) => '• ${c.tr(m.labelKey)}').join('\n')}'),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c, false), child: Text(c.tr('common_cancel'))),
            TextButton(onPressed: () => Navigator.pop(c, true), child: Text(c.tr('submit_anyway'))),
          ],
        ),
      );
      if (proceed != true || !mounted) return;
    }
    setState(() => _busyAction = 'submit');
    try {
      await widget.repo.submit(widget.taskId);
      if (mounted) showInfo(context, context.tr('submit_done'));
      _reload();
    } on ApiException catch (e) {
      // 422 TASK_DOCUMENTS_MISSING carries details.missing (server is the source of truth).
      if (!mounted) return;
      final serverMissing = e.details?['missing'];
      final extra = serverMissing is List ? '\n${serverMissing.map((m) => '• $m').join('\n')}' : '';
      showError(context, Exception('${e.message}$extra'));
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busyAction = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('task_title'))),
      body: RefreshIndicator(
        onRefresh: () async => _reload(),
        child: FutureBuilder<_TaskDetail>(
          future: _future,
          builder: (context, snap) => AsyncBody<_TaskDetail>(
            snapshot: snap,
            onRetry: _reload,
            builder: (d) => _content(context, d),
          ),
        ),
      ),
    );
  }

  Widget _busyButton(String action, String labelKey, VoidCallback? onPressed, {IconData? icon}) {
    final busy = _busyAction == action;
    return FilledButton.icon(
      onPressed: _busyAction != null ? null : onPressed,
      icon: busy
          ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2))
          : Icon(icon ?? Icons.check),
      label: Text(context.tr(labelKey)),
    );
  }

  Widget _content(BuildContext context, _TaskDetail d) {
    final t = d.task;
    final uploaded = d.uploadedTypes;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: ListTile(
            leading: const CircleAvatar(child: Icon(Icons.person_outline)),
            title: Text(t.driverName ?? context.tr('tasks_unnamed_driver')),
            subtitle: Text('${context.tr('task_created')}: ${shortDate(t.createdAt)}'),
            trailing: StatusChip(t.status),
          ),
        ),
        if (t.notes != null && t.notes!.isNotEmpty)
          Padding(padding: const EdgeInsets.symmetric(vertical: 8), child: Text(t.notes!)),
        if (t.canAccept) ...[
          const SizedBox(height: 8),
          _busyButton('accept', 'task_accept', _accept, icon: Icons.thumb_up_alt_outlined),
        ],
        SectionTitle(context.tr('visit_section')),
        if (t.visits.isEmpty) Text(context.tr('visit_none')),
        for (final v in t.visits)
          ListTile(
            dense: true,
            leading: const Icon(Icons.place_outlined),
            title: Text(shortDate(v['visitedAt'])),
            subtitle: Text([
              '${(v['lat'] as num?)?.toStringAsFixed(5) ?? '-'}, ${(v['lng'] as num?)?.toStringAsFixed(5) ?? '-'}',
              if (v['notes'] != null) v['notes'].toString(),
            ].join('\n')),
          ),
        if (t.canVisit) _busyButton('visit', 'visit_record', _visit, icon: Icons.my_location),
        SectionTitle(context.tr('docs_section')),
        _Checklist(uploaded: uploaded),
        const SizedBox(height: 8),
        for (final type in uploadableDocTypes)
          Card(
            child: ListTile(
              leading: Icon(
                uploaded.contains(type) ? Icons.check_circle : Icons.upload_file,
                color: uploaded.contains(type) ? BrandColors.green : null,
              ),
              title: Text(context.tr('doc_${type.toLowerCase()}')),
              trailing: _busyAction == 'upload:$type'
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : TextButton(
                      onPressed: t.canEditDocuments && _busyAction == null ? () => _upload(type) : null,
                      child: Text(uploaded.contains(type) ? context.tr('upload_again') : context.tr('upload_button')),
                    ),
            ),
          ),
        SectionTitle(context.tr('vehicle_title')),
        OutlinedButton.icon(
          onPressed: t.canEditDocuments && _busyAction == null ? _vehicle : null,
          icon: const Icon(Icons.local_shipping_outlined),
          label: Text(context.tr('vehicle_add')),
        ),
        if (t.kycCases.isNotEmpty) ...[
          SectionTitle(context.tr('kyc_section')),
          for (final c in t.kycCases)
            Card(
              child: ListTile(
                title: Text(context.tr('kyc_${c['type']?.toString().toLowerCase() ?? ''}')),
                trailing: StatusChip(c['status']?.toString() ?? 'SUBMITTED'),
              ),
            ),
        ],
        const SizedBox(height: 20),
        if (t.canSubmit) _busyButton('submit', 'submit_button', () => _submit(uploaded), icon: Icons.send_outlined),
        const SizedBox(height: 24),
      ],
    );
  }
}

class _Checklist extends StatelessWidget {
  final List<String> uploaded;
  const _Checklist({required this.uploaded});

  @override
  Widget build(BuildContext context) {
    final missing = missingDocs(uploaded).map((m) => m.labelKey).toSet();
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(context.tr('docs_required'), style: const TextStyle(fontWeight: FontWeight.w600)),
            const SizedBox(height: 6),
            for (final r in requiredTaskDocs)
              Row(children: [
                Icon(
                  missing.contains(r.labelKey) ? Icons.radio_button_unchecked : Icons.check_circle,
                  size: 18,
                  color: missing.contains(r.labelKey) ? BrandColors.coolGray : BrandColors.green,
                ),
                const SizedBox(width: 8),
                Expanded(child: Text(context.tr(r.labelKey))),
              ]),
          ],
        ),
      ),
    );
  }
}

/// MIME type from a picked file name (storage-kit accepts jpeg, png, webp, pdf).
String contentTypeFor(String name) {
  final lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return 'image/jpeg';
}
