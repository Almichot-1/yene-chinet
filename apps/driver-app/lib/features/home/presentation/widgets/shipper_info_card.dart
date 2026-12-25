import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../../core/localization/app_localizations.dart';

import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';

class ShipperInfoCard extends StatelessWidget {
  final String shipperName;
  final String shipperPhone;

  const ShipperInfoCard({
    super.key,
    required this.shipperName,
    required this.shipperPhone,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.pageBackground,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: colors.outline),
        boxShadow: AppShadows.light,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                Icons.person_pin_circle_rounded,
                color: colors.primaryAction,
                size: 20,
              ),
              const SizedBox(width: 8),
              Text(context.tr('jobs_shipper_info'),
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w800,
                  color: colors.primaryText,
                ),
              ),
            ],
          ),
          const SizedBox(height: 14),
          Text(
            shipperName,
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              color: colors.primaryText,
            ),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              Icon(Icons.call_outlined,
                  size: 16, color: colors.secondaryText),
              const SizedBox(width: 8),
              Text(
                shipperPhone,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w500,
                  color: colors.primaryText,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => _callShipper(context, shipperPhone),
                  icon: const Icon(Icons.call_outlined, size: 16),
                  label: Text(context.tr('job_call_shipper')),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: colors.success,
                    side: BorderSide(color: colors.success),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                    padding: const EdgeInsets.symmetric(vertical: 12),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _callShipper(BuildContext context, String phone) async {
    final uri = Uri(scheme: 'tel', path: phone);
    final dangerColor = context.appColors.danger;
    try {
      if (!await launchUrl(uri)) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(context.tr('job_call_shipper_error')),
              backgroundColor: dangerColor,
            ),
          );
        }
        return;
      }
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(context.tr('job_call_shipper_error')),
            backgroundColor: dangerColor,
          ),
        );
      }
    }
  }
}
