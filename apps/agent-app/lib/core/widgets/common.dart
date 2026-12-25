import 'package:flutter/material.dart';

import '../api_client.dart';
import '../localization/app_localizations.dart';
import '../theme/brand_colors.dart';

/// Readable message for any error thrown by the API client or a plugin.
String errorText(BuildContext context, Object error) {
  if (error is ApiException) {
    if (error.isNetwork) return context.tr('error_network');
    return error.message;
  }
  final text = error.toString();
  return text.startsWith('Exception: ') ? text.substring(11) : text;
}

void showError(BuildContext context, Object error) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(content: Text(errorText(context, error)), backgroundColor: BrandColors.brightRed),
  );
}

void showInfo(BuildContext context, String message) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
}

/// Loading / error / content for a Future.
class AsyncBody<T> extends StatelessWidget {
  final AsyncSnapshot<T> snapshot;
  final Widget Function(T data) builder;
  final VoidCallback onRetry;

  const AsyncBody({super.key, required this.snapshot, required this.builder, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    if (snapshot.hasError) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.error_outline, size: 40, color: BrandColors.brightRed),
              const SizedBox(height: 12),
              Text(errorText(context, snapshot.error!), textAlign: TextAlign.center),
              const SizedBox(height: 12),
              OutlinedButton(onPressed: onRetry, child: Text(context.tr('common_retry'))),
            ],
          ),
        ),
      );
    }
    if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
    return builder(snapshot.data as T);
  }
}

class StatusChip extends StatelessWidget {
  final String status;
  const StatusChip(this.status, {super.key});

  Color get _color {
    switch (status.toUpperCase()) {
      case 'APPROVED':
      case 'ACTIVE':
      case 'CREATED':
      case 'PAID':
        return BrandColors.green;
      case 'REJECTED':
      case 'CANCELLED':
      case 'BLOCKED':
      case 'SUSPENDED':
        return BrandColors.brightRed;
      case 'SUBMITTED':
      case 'UNDER_REVIEW':
      case 'INFO_REQUESTED':
      case 'PENDING':
        return BrandColors.orange;
      default:
        return BrandColors.darkBlue;
    }
  }

  @override
  Widget build(BuildContext context) {
    final label = context.tr('status_${status.toLowerCase()}');
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: _color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
      child: Text(
        label.startsWith('status_') ? status : label,
        style: TextStyle(color: _color, fontWeight: FontWeight.w600, fontSize: 12),
      ),
    );
  }
}

class SectionTitle extends StatelessWidget {
  final String text;
  const SectionTitle(this.text, {super.key});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 16, 4, 8),
        child: Text(text, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
      );
}
