import 'package:flutter/material.dart';
import '../localization/app_localizations.dart';
import '../theme/app_theme_tokens.dart';
import '../../shared/utils/date_formatter.dart';
import '../../features/home/models/shipment.dart';

class ShipmentCard extends StatelessWidget {
  final Shipment shipment;
  final VoidCallback onDetailsTap;
  final bool showRating;

  const ShipmentCard({
    super.key,
    required this.shipment,
    required this.onDetailsTap,
    this.showRating = false,
  });

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;
    final displayStatus = shipment.statusLabel(context);

    return Container(
      decoration: BoxDecoration(
        color: appColors.surface,
        borderRadius: BorderRadius.circular(24),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.05),
            blurRadius: 18,
            offset: Offset(0, 10),
          ),
        ],
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: [
                Expanded(
                  child: Text(
                    formatDualCalendarDateTime(
                      shipment.scheduledAt ?? shipment.date,
                    ),
                    style: TextStyle(
                      color: appColors.secondaryText,
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.5,
                    ),
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: shipment
                        .statusColor(appColors)
                        .withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(16),
                  ),
                  child: Text(
                    displayStatus,
                    style: TextStyle(
                      color: shipment.statusColor(appColors),
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            Column(
              children: [
                ShipmentLocationLine(
                  icon: Icons.circle,
                  iconColor: appColors.accent,
                  text: shipment.origin,
                  textColor: appColors.primaryText,
                  textStyle: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                ShipmentLocationLine(
                  icon: Icons.location_on,
                  iconColor: appColors.danger,
                  text: shipment.destination,
                  textColor: appColors.secondaryText,
                  textStyle: const TextStyle(fontSize: 13),
                ),
              ],
            ),
            const SizedBox(height: 18),
            Divider(color: appColors.outline),
            const SizedBox(height: 12),
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${context.tr('shipments.fields.cargo')}: ${shipment.cargoType ?? '-'}',
                    style: TextStyle(
                      color: appColors.primaryText,
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '${context.tr('shipments.fields.weight')}: ${shipment.weight ?? '-'}',
                    style: TextStyle(
                      color: appColors.secondaryText,
                      fontSize: 13,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '${context.tr('shipments.fields.notes')}: ${shipment.loadDescription ?? '-'}',
                    style: TextStyle(
                      color: appColors.secondaryText,
                      fontSize: 13,
                    ),
                  ),
                ],
              ),
            ),
            Row(
              children: [
                CircleAvatar(
                  radius: 20,
                  backgroundColor: appColors.surfaceVariant,
                  child: Icon(
                    Icons.person,
                    color: appColors.primaryAction,
                    size: 20,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        shipment.driverName,
                        style: TextStyle(
                          color: appColors.primaryText,
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        shipment.localizedTruckType(context),
                        style: TextStyle(
                          color: appColors.secondaryText,
                          fontSize: 12,
                        ),
                      ),
                      if (showRating) ...[
                        const SizedBox(height: 2),
                        Row(
                          children: [
                            if (shipment.driverRating > 0) ...[
                              const Icon(
                                Icons.star,
                                size: 14,
                                color: Colors.amber,
                              ),
                              const SizedBox(width: 4),
                            ],
                            Text(
                              shipment.driverRating > 0
                                  ? shipment.driverRating.toStringAsFixed(1)
                                  : '--',
                              style: TextStyle(
                                color: appColors.secondaryText,
                                fontSize: 12,
                              ),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      shipment.amount,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: shipment.isCancelled
                            ? appColors.secondaryText
                            : shipment.isDelivered || shipment.isCompleted
                            ? appColors.success
                            : appColors.accent,
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        decoration: shipment.isCancelled
                            ? TextDecoration.lineThrough
                            : TextDecoration.none,
                      ),
                    ),
                    const SizedBox(height: 6),
                    FilledButton(
                      onPressed: onDetailsTap,
                      style: FilledButton.styleFrom(
                        backgroundColor: context.appColors.primaryAction,
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 6,
                        ),
                        minimumSize: const Size(0, 0),
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(8),
                        ),
                        textStyle: const TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      child: Text(context.tr('shipments.history.details')),
                    ),
                  ],
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class ShipmentLocationLine extends StatelessWidget {
  final IconData icon;
  final Color iconColor;
  final String text;
  final Color textColor;
  final TextStyle textStyle;

  const ShipmentLocationLine({
    super.key,
    required this.icon,
    required this.iconColor,
    required this.text,
    required this.textColor,
    required this.textStyle,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 18,
          child: Center(
            child: Icon(
              icon,
              size: icon == Icons.circle ? 10 : 16,
              color: iconColor,
            ),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Text(text, style: textStyle.copyWith(color: textColor)),
        ),
      ],
    );
  }
}