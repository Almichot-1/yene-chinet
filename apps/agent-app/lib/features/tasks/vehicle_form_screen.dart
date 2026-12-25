import 'package:flutter/material.dart';

import '../../core/localization/app_localizations.dart';
import '../../core/widgets/common.dart';
import '../agent_repository.dart';

/// POST /agents/me/tasks/:id/vehicle — vehicle of the task driver (plate, type, capacity).
class VehicleFormScreen extends StatefulWidget {
  final AgentRepository repo;
  final String taskId;
  const VehicleFormScreen({super.key, required this.repo, required this.taskId});

  @override
  State<VehicleFormScreen> createState() => _VehicleFormScreenState();
}

const vehicleCategories = ['PICKUP', 'MINI_TRUCK', 'MEDIUM_TRUCK', 'HEAVY_TRUCK'];

class _VehicleFormScreenState extends State<VehicleFormScreen> {
  final _form = GlobalKey<FormState>();
  final _plate = TextEditingController();
  final _brand = TextEditingController();
  final _model = TextEditingController();
  final _year = TextEditingController();
  final _kg = TextEditingController();
  final _m3 = TextEditingController();
  String _category = vehicleCategories.first;
  bool _busy = false;

  @override
  void dispose() {
    for (final c in [_plate, _brand, _model, _year, _kg, _m3]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _busy = true);
    try {
      await widget.repo.addVehicle(widget.taskId, {
        'plateNumber': _plate.text.trim().toUpperCase(),
        'vehicleType': _category,
        'vehicleCategoryCode': _category,
        if (_brand.text.trim().isNotEmpty) 'brand': _brand.text.trim(),
        if (_model.text.trim().isNotEmpty) 'model': _model.text.trim(),
        if (_year.text.trim().isNotEmpty) 'year': int.parse(_year.text.trim()),
        'capacityKg': double.parse(_kg.text.trim()),
        if (_m3.text.trim().isNotEmpty) 'capacityM3': double.parse(_m3.text.trim()),
        'makeActive': true,
      });
      if (!mounted) return;
      showInfo(context, context.tr('vehicle_saved'));
      Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) showError(context, e);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String? _positive(String? v, {bool required = true}) {
    if (v == null || v.trim().isEmpty) return required ? context.tr('error_required') : null;
    final n = double.tryParse(v.trim());
    return (n == null || n <= 0) ? context.tr('error_number') : null;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(context.tr('vehicle_title'))),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            TextFormField(
              controller: _plate,
              textCapitalization: TextCapitalization.characters,
              decoration: InputDecoration(labelText: context.tr('vehicle_plate')),
              validator: (v) => (v == null || v.trim().length < 2) ? context.tr('error_required') : null,
            ),
            const SizedBox(height: 12),
            DropdownButtonFormField<String>(
              initialValue: _category,
              decoration: InputDecoration(labelText: context.tr('vehicle_category')),
              items: [
                for (final c in vehicleCategories)
                  DropdownMenuItem(value: c, child: Text(context.tr('vehicle_${c.toLowerCase()}'))),
              ],
              onChanged: (v) => setState(() => _category = v ?? _category),
            ),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: TextFormField(controller: _brand, decoration: InputDecoration(labelText: context.tr('vehicle_brand')))),
              const SizedBox(width: 12),
              Expanded(child: TextFormField(controller: _model, decoration: InputDecoration(labelText: context.tr('vehicle_model')))),
            ]),
            const SizedBox(height: 12),
            TextFormField(
              controller: _year,
              keyboardType: TextInputType.number,
              decoration: InputDecoration(labelText: context.tr('vehicle_year')),
              validator: (v) {
                if (v == null || v.trim().isEmpty) return null;
                final y = int.tryParse(v.trim());
                return (y == null || y < 1950 || y > 2100) ? context.tr('error_number') : null;
              },
            ),
            const SizedBox(height: 12),
            Row(children: [
              Expanded(
                child: TextFormField(
                  controller: _kg,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(labelText: context.tr('vehicle_capacity_kg')),
                  validator: _positive,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: TextFormField(
                  controller: _m3,
                  keyboardType: const TextInputType.numberWithOptions(decimal: true),
                  decoration: InputDecoration(labelText: context.tr('vehicle_capacity_m3')),
                  validator: (v) => _positive(v, required: false),
                ),
              ),
            ]),
            const SizedBox(height: 20),
            FilledButton(onPressed: _busy ? null : _submit, child: Text(context.tr('vehicle_save'))),
          ],
        ),
      ),
    );
  }
}
