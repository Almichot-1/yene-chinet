import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:cached_network_image/cached_network_image.dart';
import '../../../../core/config.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/info_row.dart';
import '../../../../shared/utils/date_formatter.dart';
import '../../../disputes/presentation/screens/dispute_page.dart';
import '../../models/shipment.dart';
import '../../data/shipment_repository.dart';
import 'pdf_viewer_screen.dart';

class ShipmentHistoryDetailScreen extends ConsumerWidget {
  final Shipment shipment;

  const ShipmentHistoryDetailScreen({super.key, required this.shipment});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      appBar: AppBar(
        leading: IconButton(
          icon: Icon(Icons.arrow_back_rounded, color: colors.accent),
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          onPressed: () => Navigator.pop(context),
        ),
        title: Text(
          context.tr('shipment.details.title'),
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w800,
            fontSize: 18,
          ),
        ),
        centerTitle: true,
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _StatusHero(shipment: shipment, colors: colors),
          const SizedBox(height: 16),
          _SectionCard(
            title: context.tr('shipment.details.route'),
            icon: Icons.route_rounded,
            colors: colors,
            child: _buildRouteSection(context, colors),
          ),
          const SizedBox(height: 16),
          _SectionCard(
            title: context.tr('shipment.details.driver'),
            icon: Icons.person_rounded,
            colors: colors,
            child: _buildDriverSection(context, colors),
          ),
          const SizedBox(height: 16),
          _SectionCard(
            title: context.tr('shipment.details.cargo'),
            icon: Icons.inventory_2_rounded,
            colors: colors,
            child: _buildCargoSection(context, colors),
          ),
          const SizedBox(height: 16),
          _SectionCard(
            title: context.tr('shipment.details.price'),
            icon: Icons.receipt_long_rounded,
            colors: colors,
            child: _buildPriceSection(context, colors),
          ),
          if (shipment.pickupPhotoUrls.isNotEmpty ||
              shipment.pickupDocumentUrl != null ||
              shipment.deliveryPhotoUrls.isNotEmpty ||
              shipment.deliveryDocumentUrl != null) ...[
            const SizedBox(height: 16),
            _SectionCard(
              title: context.tr('shipment.details.proof'),
              icon: Icons.image_rounded,
              colors: colors,
              child: _buildProofSection(context, colors, ref),
            ),
          ],
          const SizedBox(height: 16),
          _SectionCard(
            title: context.tr('shipment.details.timeline'),
            icon: Icons.schedule_rounded,
            colors: colors,
            child: _buildTimelineSection(context, colors),
          ),
          if (shipment.isDisputable) ...[
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: OutlinedButton.icon(
                onPressed: () => Navigator.pushNamed(
                  context,
                  DisputePage.routeName,
                  arguments: shipment,
                ),
                icon: Icon(Icons.flag_outlined, color: colors.danger),
                label: Text(
                  context.tr('trip.tracking.reportIssue'),
                  style: TextStyle(
                    color: colors.danger,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                style: OutlinedButton.styleFrom(
                  side: BorderSide(color: colors.danger, width: 1.5),
                  minimumSize: const Size(0, 48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildRouteSection(BuildContext context, AppSemanticColors colors) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _LocationLine(
          icon: Icons.circle,
          iconColor: colors.accent,
          text: shipment.origin,
          textColor: colors.primaryText,
          textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 12),
        _LocationLine(
          icon: Icons.location_on,
          iconColor: colors.danger,
          text: shipment.destination,
          textColor: colors.secondaryText,
          textStyle: const TextStyle(fontSize: 14),
        ),
      ],
    );
  }

  Widget _buildDriverSection(BuildContext context, AppSemanticColors colors) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        InfoRow(
          label: context.tr('shipment.details.name'),
          value: shipment.driverName,
          colors: colors,
        ),
        if (shipment.truckType.isNotEmpty)
          InfoRow(
            label: context.tr('shipment.details.vehicle'),
            value: shipment.localizedTruckType(context),
            colors: colors,
          ),
        if (shipment.driverPhone != null && shipment.driverPhone!.isNotEmpty)
          InfoRow(
            label: context.tr('shipment.details.phone'),
            value: shipment.driverPhone!,
            colors: colors,
          ),
        if (shipment.vehiclePlateNumber != null &&
            shipment.vehiclePlateNumber!.isNotEmpty)
          InfoRow(
            label: context.tr('shipment.details.plate'),
            value: shipment.vehiclePlateNumber!,
            colors: colors,
          ),
        _RatingInfoRow(
          label: context.tr('shipment.details.rating'),
          rating: shipment.driverRating,
          colors: colors,
        ),
      ],
    );
  }

  Widget _buildCargoSection(BuildContext context, AppSemanticColors colors) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (shipment.cargoType != null && shipment.cargoType!.isNotEmpty)
          InfoRow(
            label: context.tr('shipment.details.type'),
            value: shipment.cargoType!,
            colors: colors,
          ),
        if (shipment.weight != null && shipment.weight!.isNotEmpty)
          InfoRow(
            label: context.tr('shipment.details.weight'),
            value: shipment.weight!,
            colors: colors,
          ),
        if (shipment.loadDescription != null &&
            shipment.loadDescription!.isNotEmpty)
          InfoRow(
            label: context.tr('shipment.details.description'),
            value: shipment.loadDescription!,
            colors: colors,
          ),
      ],
    );
  }

  Widget _buildPriceSection(BuildContext context, AppSemanticColors colors) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        InfoRow(
          label: context.tr('shipment.details.total'),
          value: shipment.amount,
          colors: colors,
          isBold: true,
        ),
      ],
    );
  }

  Widget _buildProofSection(
    BuildContext context,
    AppSemanticColors colors,
    WidgetRef ref,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (shipment.pickupConfirmedAt != null)
          InfoRow(
            label: context.tr('shipment.details.pickupConfirmed'),
            value: formatDualCalendarDateTime(shipment.pickupConfirmedAt!),
            colors: colors,
          ),
        if (shipment.deliveryConfirmedAt != null)
          InfoRow(
            label: context.tr('shipment.details.deliveryConfirmed'),
            value: formatDualCalendarDateTime(shipment.deliveryConfirmedAt!),
            colors: colors,
          ),
        if (shipment.customerConfirmedAt != null)
          InfoRow(
            label: context.tr('shipment.details.customerConfirmed'),
            value: formatDualCalendarDateTime(shipment.customerConfirmedAt!),
            colors: colors,
          ),
        if (shipment.pickupPhotoUrls.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            context.tr('trip.tracking.pickupPhotos'),
            style: TextStyle(
              color: colors.secondaryText,
              fontSize: 12,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 6),
          SizedBox(
            height: 72,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: shipment.pickupPhotoUrls.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, i) => GestureDetector(
                onTap: () =>
                    _showPhotoViewer(context, shipment.pickupPhotoUrls[i]),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: CachedNetworkImage(
                    imageUrl: shipment.pickupPhotoUrls[i],
                    width: 72,
                    height: 72,
                    fit: BoxFit.cover,
                    errorWidget: (_, _, _) => Container(
                      width: 72,
                      height: 72,
                      color: colors.surfaceVariant,
                      child: Icon(
                        Icons.broken_image,
                        color: colors.secondaryText,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
        if (shipment.deliveryPhotoUrls.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            context.tr('trip.tracking.deliveryPhotos'),
            style: TextStyle(
              color: colors.secondaryText,
              fontSize: 12,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 6),
          SizedBox(
            height: 72,
            child: ListView.separated(
              scrollDirection: Axis.horizontal,
              itemCount: shipment.deliveryPhotoUrls.length,
              separatorBuilder: (_, _) => const SizedBox(width: 8),
              itemBuilder: (context, i) => GestureDetector(
                onTap: () =>
                    _showPhotoViewer(context, shipment.deliveryPhotoUrls[i]),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: CachedNetworkImage(
                    imageUrl: shipment.deliveryPhotoUrls[i],
                    width: 72,
                    height: 72,
                    fit: BoxFit.cover,
                    errorWidget: (_, _, _) => Container(
                      width: 72,
                      height: 72,
                      color: colors.surfaceVariant,
                      child: Icon(
                        Icons.broken_image,
                        color: colors.secondaryText,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
        if (shipment.contractPdfUrl != null) ...[
          const SizedBox(height: 12),
          Container(
            width: double.infinity,
            decoration: BoxDecoration(
              border: Border.all(
                color: colors.primaryAction.withValues(alpha: 0.4),
              ),
              borderRadius: BorderRadius.circular(12),
              color: colors.primaryAction.withValues(alpha: 0.06),
            ),
            child: InkWell(
              borderRadius: BorderRadius.circular(12),
              onTap: () =>
                  _openContractPdf(context, ref, shipment.contractPdfUrl!),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 12,
                ),
                child: Row(
                  children: [
                    Icon(
                      Icons.description_outlined,
                      size: 22,
                      color: colors.primaryAction,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        context.tr('trip.action.viewContractPdf'),
                        style: TextStyle(
                          color: colors.primaryAction,
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    Icon(
                      Icons.open_in_new,
                      size: 16,
                      color: colors.primaryAction,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ],
    );
  }

  Future<void> _openContractPdf(
    BuildContext context,
    WidgetRef ref,
    String url,
  ) async {
    if (url.trim().isEmpty) {
      if (context.mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(context.tr('error.invalidUrl'))));
      }
      return;
    }
    try {
      var target = url;
      if (url.startsWith(contractMarkerPrefix)) {
        // Contract PDFs are private: ask order-service for a short-lived
        // signed URL (GET /orders/:id/contract).
        final orderId = url.substring(contractMarkerPrefix.length);
        final signed = await ref
            .read(shipmentRepositoryProvider)
            .getContractUrl(shipmentId: orderId);
        if (signed == null || signed.isEmpty) {
          throw Exception('Contract not ready');
        }
        target = signed;
      }
      final uri = Uri.parse(resolveDocUrl(target));
      if (!context.mounted) return;
      Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => PdfViewerScreen(
            url: uri.toString(),
            title: context.tr('document.viewTitle'),
          ),
        ),
      );
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(context.tr('error.cannotOpenDocument'))),
        );
      }
    }
  }

  void _showPhotoViewer(BuildContext context, String url) {
    if (url.trim().isEmpty) return;
    showDialog<void>(
      context: context,
      builder: (dialogContext) => Dialog(
        backgroundColor: Colors.black,
        insetPadding: EdgeInsets.zero,
        child: Stack(
          children: [
            Positioned.fill(
              child: InteractiveViewer(
                maxScale: 5,
                child: Center(
                  child: CachedNetworkImage(
                    imageUrl: url,
                    fit: BoxFit.contain,
                    placeholder: (_, _) => const Center(
                      child: CircularProgressIndicator(color: Colors.white),
                    ),
                    errorWidget: (_, _, _) => const Icon(
                      Icons.broken_image,
                      color: Colors.white54,
                      size: 64,
                    ),
                  ),
                ),
              ),
            ),
            Positioned(
              top: 24,
              right: 16,
              child: IconButton(
                onPressed: () => Navigator.of(dialogContext).pop(),
                icon: const Icon(Icons.close, color: Colors.white),
                style: IconButton.styleFrom(backgroundColor: Colors.black54),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTimelineSection(BuildContext context, AppSemanticColors colors) {
    // Use the latest *real* status-change event rather than DateTime.now(),
    // which re-computed on every rebuild and implied the status changed "now".
    final statusOn =
        shipment.customerConfirmedAt ??
        shipment.deliveryConfirmedAt ??
        shipment.pickupConfirmedAt ??
        shipment.scheduledAt ??
        shipment.date;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _TimelineStep(
          title: context.tr('shipment.details.created'),
          subtitle: formatDualCalendarDateTime(shipment.date),
          isCompleted: true,
          colors: colors,
        ),
        if (shipment.pickupConfirmedAt != null)
          _TimelineStep(
            title: context.tr('shipment.details.pickedUp'),
            subtitle: formatDualCalendarDateTime(shipment.pickupConfirmedAt!),
            isCompleted: true,
            colors: colors,
          ),
        if (shipment.deliveryConfirmedAt != null)
          _TimelineStep(
            title: context.tr('shipment.details.delivered'),
            subtitle: formatDualCalendarDateTime(shipment.deliveryConfirmedAt!),
            isCompleted: true,
            colors: colors,
          ),
        if (shipment.customerConfirmedAt != null)
          _TimelineStep(
            title: context.tr('shipment.details.confirmed'),
            subtitle: formatDualCalendarDateTime(shipment.customerConfirmedAt!),
            isCompleted: true,
            colors: colors,
          ),
        _TimelineStep(
          title: shipment.statusLabel(context),
          subtitle: formatDualCalendarDateTime(statusOn),
          isCompleted: true,
          isLast: true,
          colors: colors,
        ),
      ],
    );
  }
}

class _StatusHero extends StatelessWidget {
  final Shipment shipment;
  final AppSemanticColors colors;

  const _StatusHero({required this.shipment, required this.colors});

  @override
  Widget build(BuildContext context) {
    final statusColor = shipment.statusColor(colors);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 20),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            decoration: BoxDecoration(
              color: statusColor.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(20),
            ),
            child: Text(
              shipment.statusLabel(context).toUpperCase(),
              style: TextStyle(
                color: statusColor,
                fontSize: 13,
                fontWeight: FontWeight.w800,
                letterSpacing: 1.2,
              ),
            ),
          ),
          const SizedBox(height: 12),
          Text(
            formatDualCalendarDateTime(shipment.date),
            style: TextStyle(color: colors.secondaryText, fontSize: 14),
          ),
        ],
      ),
    );
  }
}

class _SectionCard extends StatelessWidget {
  final String title;
  final IconData icon;
  final Widget child;
  final AppSemanticColors colors;

  const _SectionCard({
    required this.title,
    required this.icon,
    required this.child,
    required this.colors,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
        boxShadow: const [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.05),
            blurRadius: 18,
            offset: Offset(0, 10),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 18, color: colors.primaryAction),
              const SizedBox(width: 8),
              Text(
                title,
                style: TextStyle(
                  color: colors.secondaryText,
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  letterSpacing: 0.5,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          child,
        ],
      ),
    );
  }
}

class _RatingInfoRow extends StatelessWidget {
  final String label;
  final double rating;
  final AppSemanticColors colors;

  const _RatingInfoRow({
    required this.label,
    required this.rating,
    required this.colors,
  });

  @override
  Widget build(BuildContext context) {
    final hasRating = rating > 0;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 100,
            child: Text(
              label,
              style: TextStyle(color: colors.secondaryText, fontSize: 13),
            ),
          ),
          Expanded(
            child: hasRating
                ? Row(
                    children: [
                      const Icon(Icons.star, size: 16, color: Colors.amber),
                      const SizedBox(width: 4),
                      Text(
                        rating.toStringAsFixed(1),
                        style: TextStyle(
                          color: colors.primaryText,
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  )
                : Text(
                    '--',
                    style: TextStyle(
                      color: colors.primaryText,
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

class _LocationLine extends StatelessWidget {
  final IconData icon;
  final Color iconColor;
  final String text;
  final Color textColor;
  final TextStyle textStyle;

  const _LocationLine({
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

class _TimelineStep extends StatelessWidget {
  final String title;
  final String subtitle;
  final bool isCompleted;
  final bool isLast;
  final AppSemanticColors colors;

  const _TimelineStep({
    required this.title,
    required this.subtitle,
    this.isCompleted = true,
    this.isLast = false,
    required this.colors,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Column(
          children: [
            Container(
              width: 12,
              height: 12,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: isCompleted ? colors.success : colors.outline,
              ),
            ),
            if (!isLast)
              Container(
                width: 2,
                height: 32,
                color: isCompleted
                    ? colors.success.withValues(alpha: 0.3)
                    : colors.outline,
              ),
          ],
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Padding(
            padding: EdgeInsets.only(bottom: isLast ? 0 : 20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    color: colors.primaryText,
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: TextStyle(color: colors.secondaryText, fontSize: 12),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
