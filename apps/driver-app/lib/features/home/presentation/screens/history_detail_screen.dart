import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/config.dart';
import '../../../../core/theme/app_shadows.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/widgets/branded_header.dart';
import '../../../../core/widgets/page_header.dart';
import '../../../auth/providers/auth_provider.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/utils/vehicle_labels.dart';
import '../../models/shipment_offer.dart';
import '../../models/trip.dart';
import '../widgets/shipper_info_card.dart';
import '../../../../core/localization/app_localizations.dart';
import 'pdf_viewer_screen.dart';

/// Unified detail screen for completed, cancelled, and rejected job history.
///
/// Accepts either a [Trip] (completed / cancelled) or a [ShipmentOffer]
/// (rejected). Sections render conditionally based on type — shared content
/// (route, cargo, customer) renders the same, type-specific sections
/// (earnings, offered price, cancellation info, timeline, proof) toggle.
class HistoryDetailScreen extends ConsumerWidget {
  final Trip? trip;
  final ShipmentOffer? offer;

  const HistoryDetailScreen({
    super.key,
    this.trip,
    this.offer,
  });

  bool get _isTrip => trip != null;
  bool get _isCompleted => trip?.isCompleted == true;
  bool get _isCancelled => trip?.isCancelled == true;
  bool get _isRejected => offer?.isRejected == true;

  Future<String?> getValidToken(WidgetRef ref) async {
    try {
      return await ref.read(authProvider.notifier).getValidAccessToken();
    } catch (_) {
      return null;
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;

    return Scaffold(
      backgroundColor: colors.pageBackground,
      body: Column(
        children: [
          BrandedHeader(
            child: PageHeader(
              titleKey: _isRejected
                  ? 'history_offer_details'
                  : 'history_trip_details',
            ),
          ),
          Expanded(
            child: SafeArea(
              top: false,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
          // ── 1. Status Hero ──
          _StatusHero(
            isCompleted: _isCompleted,
            isCancelled: _isCancelled,
            isRejected: _isRejected,
            dateStr: DateFormatter.formatDate(
              _isTrip
                  ? (trip!.completedAt ?? trip!.createdAt)
                  : offer!.createdAt,
              context,
            ),
          ),
          const SizedBox(height: 16),

          // ── 2. Route Card ──
          _SectionCard(
            title: context.tr('history_route'),
            icon: Icons.route_rounded,
            child: _buildRouteSection(context),
          ),
          const SizedBox(height: 16),

          // ── 3. Job Info Card ──
          _SectionCard(
            title: context.tr('history_job_info'),
            icon: Icons.assignment_rounded,
            child: _buildJobInfoSection(context),
          ),
          const SizedBox(height: 16),

          // ── 4. Timeline (trips only) ──
          if (_isTrip) ...[
            _SectionCard(
              title: context.tr('history_timeline'),
              icon: Icons.schedule_rounded,
              child: _buildTimelineSection(context),
            ),
            const SizedBox(height: 16),
          ],

          // ── 5. Financial ──
          if (_isCompleted) ...[
            _SectionCard(
              title: context.tr('history_earnings'),
              icon: Icons.monetization_on_outlined,
              child: _buildEarningsSection(context),
            ),
            const SizedBox(height: 16),
          ],
          if (_isCancelled) ...[
            _SectionCard(
              title: context.tr('history_cancellation'),
              icon: Icons.cancel_outlined,
              child: _buildCancellationSection(context),
            ),
            const SizedBox(height: 16),
          ],

          // ── 6. Shipper Card ──
          if (_customerName != null || _customerPhone != null) ...[
            _SectionCard(
              title: context.tr('history_shipper'),
              icon: Icons.person_outline_rounded,
              child: _buildCustomerSection(context),
            ),
            const SizedBox(height: 16),
          ],

          // ── 7. Proof of Delivery (completed with media) ──
          if (_isCompleted && _hasProof) ...[
            _SectionCard(
              title: context.tr('history_proof_of_delivery'),
              icon: Icons.verified_rounded,
              child: _buildProofSection(context, ref),
            ),
            const SizedBox(height: 16),
          ],
        ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  // ── Data accessors ──

  String? get _customerName =>
      _isTrip ? trip!.customerName : offer!.shipment.customerName;

  String? get _customerPhone =>
      _isTrip ? trip!.customerPhone : offer!.shipment.customerPhone;

  bool get _hasProof => _isCompleted;

  // ── Section builders ──

  Widget _buildRouteSection(BuildContext context) {
    final colors = context.appColors;

    // Build multi-line pickup address
    final pickupLines = <String>[];
    if (_isTrip) {
      if (trip!.pickupLabel != null) pickupLines.add(trip!.pickupLabel!);
      if (trip!.pickupAddressLine1 != null) pickupLines.add(trip!.pickupAddressLine1!);
      if (trip!.pickupAddressLine2 != null) pickupLines.add(trip!.pickupAddressLine2!);
      final cityRegion = [
        trip!.pickupCity,
        trip!.pickupRegion,
      ].where((x) => x != null && x.isNotEmpty).join(', ');
      if (cityRegion.isNotEmpty) pickupLines.add(cityRegion);
      // Fallback: if no structured fields were populated, use the flat address
      if (pickupLines.isEmpty) pickupLines.add(trip!.pickupAddress);
    } else {
      pickupLines.add(offer!.shipment.pickupLocation);
    }

    // Build multi-line dropoff address
    final dropoffLines = <String>[];
    if (_isTrip) {
      if (trip!.dropoffLabel != null) dropoffLines.add(trip!.dropoffLabel!);
      if (trip!.dropoffAddressLine1 != null) dropoffLines.add(trip!.dropoffAddressLine1!);
      if (trip!.dropoffAddressLine2 != null) dropoffLines.add(trip!.dropoffAddressLine2!);
      final cityRegion = [
        trip!.dropoffCity,
        trip!.dropoffRegion,
      ].where((x) => x != null && x.isNotEmpty).join(', ');
      if (cityRegion.isNotEmpty) dropoffLines.add(cityRegion);
      // Fallback: if no structured fields were populated, use the flat address
      if (dropoffLines.isEmpty) dropoffLines.add(trip!.dropoffAddress);
    } else {
      dropoffLines.add(offer!.shipment.dropoffLocation);
    }

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 16,
            child: Column(
              children: [
                const SizedBox(height: 2),
                Icon(Icons.circle, size: 12, color: colors.accent),
                Expanded(
                  child: Center(
                    child: Container(width: 2, color: colors.outline),
                  ),
                ),
                Icon(Icons.location_on_rounded,
                    size: 14, color: colors.danger),
              ],
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('job_request_pickup_label'),
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: colors.secondaryText,
                    letterSpacing: 0.5,
                  ),
                ),
                const SizedBox(height: 4),
                ...pickupLines.map((line) => Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Text(
                    line,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      color: colors.primaryText,
                    ),
                  ),
                )),
                const SizedBox(height: 16),
                Text(
                  context.tr('job_request_destination_label'),
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                    color: colors.secondaryText,
                    letterSpacing: 0.5,
                  ),
                ),
                const SizedBox(height: 4),
                ...dropoffLines.map((line) => Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Text(
                    line,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      color: colors.primaryText,
                    ),
                  ),
                )),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildJobInfoSection(BuildContext context) {
    final colors = context.appColors;

    final rawVehicleType = _isTrip
        ? trip!.vehicleType
        : offer!.shipment.vehicleType;
    final vehicleType = rawVehicleType == null || rawVehicleType.isEmpty
        ? null
        : vehicleTypeLabel(context, rawVehicleType,
            fallbackKey: 'history_vehicle');
    final distanceKm = _isTrip
        ? trip!.distanceKm
        : offer!.shipment.distanceKm;
    final cargoTypeValue = _isTrip
        ? trip!.cargoType
        : offer!.shipment.cargoType;
    final cargoDescValue = _isTrip
        ? trip!.cargoDescription
        : offer!.shipment.cargoDescription;
    final hasCargoType =
        cargoTypeValue != null && cargoTypeValue.isNotEmpty;
    final hasCargoDesc =
        cargoDescValue != null && cargoDescValue.isNotEmpty;
    final weightKg = _isTrip ? trip!.weightKg : offer!.shipment.weightKg;

    return Column(
      children: [
        if (vehicleType != null)
          _labeledRow(colors, context.tr('history_vehicle'), vehicleType,
              Icons.local_shipping_outlined),
        if (distanceKm != null)
          _labeledRow(colors, context.tr('history_distance'),
              '${distanceKm.toStringAsFixed(1)} km',
              Icons.route_outlined),
        if (_isTrip &&
            trip!.startedAt != null &&
            trip!.completedAt != null)
          _labeledRow(
            colors,
            context.tr('history_duration'),
            DateFormatter.formatDuration(trip!.startedAt!, trip!.completedAt!),
            Icons.access_time_rounded,
          ),
        // Cargo Type row — shown when cargoType is available
        if (hasCargoType)
          _labeledRow(colors, context.tr('job_request_cargo_type'), cargoTypeValue,
              Icons.inventory_2_outlined),
        // Description row — shown when cargoDescription is available,
        // AND either cargoType is also shown (both exist) or cargoType is
        // absent (fallback: label it 'Cargo' for backward compatibility)
        if (hasCargoDesc)
          _labeledRow(
            colors,
            hasCargoType ? context.tr('history_description') : context.tr('history_cargo'),
            cargoDescValue,
            hasCargoType
                ? Icons.description_outlined
                : Icons.inventory_2_outlined,
          ),
        if (weightKg != null)
          _labeledRow(colors, context.tr('job_request_weight'),
              '${weightKg.toStringAsFixed(0)} kg',
              Icons.monitor_weight_outlined),
      ],
    );
  }

  Widget _buildTimelineSection(BuildContext context) {
    final colors = context.appColors;
    final t = trip!;

    final entries = <_TimelineEntry>[
      _TimelineEntry(
        icon: Icons.add_circle_outline,
        label: context.tr('history_created'),
        dateTime: t.createdAt,
        color: colors.secondaryText,
      ),
      if (t.startedAt != null)
        _TimelineEntry(
          icon: Icons.play_circle_outline,
          label: context.tr('history_started'),
          dateTime: t.startedAt!,
          color: colors.accent,
        ),
      if (t.pickupConfirmedAt != null)
        _TimelineEntry(
          icon: Icons.inventory_2_rounded,
          label: context.tr('history_picked_up'),
          dateTime: t.pickupConfirmedAt!,
          color: colors.accent,
        ),
      if (t.deliveryConfirmedAt != null)
        _TimelineEntry(
          icon: Icons.check_circle_outline,
          label: context.tr('history_delivered'),
          dateTime: t.deliveryConfirmedAt!,
          color: colors.success,
        ),
    ];

    // Completed/cancelled at the end
    if (t.completedAt != null) {
      entries.add(_TimelineEntry(
        icon: t.isCancelled
            ? Icons.cancel_outlined
            : Icons.check_circle_rounded,
        label: t.isCancelled ? context.tr('history_cancelled') : context.tr('history_completed'),
        dateTime: t.completedAt!,
        color: t.isCancelled ? colors.danger : colors.success,
      ));
    }

    return Column(
      children: [
        for (int i = 0; i < entries.length; i++) ...[
          _buildTimelineRow(context, colors, entries[i]),
          if (i < entries.length - 1)
            Container(
              margin: const EdgeInsets.only(left: 8),
              width: 1.5,
              height: 20,
              color: colors.outline.withAlpha(100),
            ),
        ],
      ],
    );
  }

  Widget _buildTimelineRow(BuildContext context, AppSemanticColors colors, _TimelineEntry entry) {
    return Row(
      children: [
        Icon(entry.icon, size: 18, color: entry.color),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            entry.label,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: colors.primaryText,
            ),
          ),
        ),
        Text(
          DateFormatter.formatDate(entry.dateTime, context),
          style: TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w600,
            color: colors.secondaryText,
          ),
        ),
      ],
    );
  }

  Widget _buildCustomerSection(BuildContext context) {
    return ShipperInfoCard(
      shipperName: _customerName ?? context.tr('history_customer'),
      shipperPhone: _customerPhone ?? '',
    );
  }

  Widget _buildEarningsSection(BuildContext context) {
    final colors = context.appColors;
    return _labeledRow(
      colors,
      context.tr('history_trip_fare'),
      '${trip!.estimatedPrice.toStringAsFixed(0)} ETB',
      Icons.monetization_on_rounded,
      valueColor: Colors.green[700],
    );
  }

  Widget _buildCancellationSection(BuildContext context) {
    final colors = context.appColors;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(Icons.cancel_outlined, size: 18, color: colors.danger),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                context.tr('history_cancelled'),
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w800,
                  color: colors.danger,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                DateFormatter.formatDate(trip!.completedAt ?? trip!.createdAt, context),
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: colors.secondaryText,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildProofSection(BuildContext context, WidgetRef ref) {
    final colors = context.appColors;
    final t = trip!;

    // Collect photo media items
    final photoItems = <_MediaItem>[];
    if (t.pickupPhotoUrl != null) {
      photoItems.add(_MediaItem(context.tr('job_request_pickup_label'), t.pickupPhotoUrl!));
    }
    if (t.dropoffPhotoUrl != null) {
      photoItems.add(_MediaItem(context.tr('job_request_destination_label'), t.dropoffPhotoUrl!));
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // ── Photo thumbnails row ──
        if (photoItems.isNotEmpty)
          Row(
            children: [
              for (int i = 0; i < photoItems.length; i++) ...[
                if (i > 0) const SizedBox(width: 12),
                Expanded(
                  child: _PhotoThumbnail(
                    item: photoItems[i],
                    onTap: () => _openFullScreenImage(context, photoItems[i]),
                  ),
                ),
              ],
            ],
          ),

        // ── Contract PDF (below photos or standalone) ──
        if (t.contractUrl != null && t.customerConfirmed) ...[
          if (photoItems.isNotEmpty) const SizedBox(height: 20),
          _buildContractCard(context, t.contractUrl!, ref),
        ] else if (photoItems.isNotEmpty) ...[
          // Contract not yet generated, but photos exist
          const SizedBox(height: 20),
          _ContractPlaceholder(),
        ] else ...[
          // No media at all — placeholder text only
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Text(
              context.tr('history_no_proof_yet'),
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: colors.secondaryText,
              ),
            ),
          ),
          _ContractPlaceholder(),
        ],
      ],
    );
  }

  Widget _buildContractCard(BuildContext context, String url, WidgetRef ref) {
    final colors = context.appColors;
    return GestureDetector(
      onTap: () => _openContract(context, url, ref),
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: colors.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: colors.outline.withAlpha(76)),
        ),
        child: Row(
          children: [
            Icon(Icons.picture_as_pdf_rounded,
                size: 24, color: Colors.red[700]),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    context.tr('history_contract'),
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: colors.primaryText,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    context.tr('history_tap_to_open_pdf'),
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w500,
                      color: colors.secondaryText,
                    ),
                  ),
                ],
              ),
            ),
            Icon(Icons.open_in_new_rounded,
                size: 18, color: colors.secondaryText),
          ],
        ),
      ),
    );
  }

Future<void> _openContract(BuildContext context, String url, WidgetRef ref) async {
    final resolved = resolveDocUrl(url);
    var uri = Uri.parse(resolved);
    if (uri.scheme != 'https' && uri.scheme != 'http') {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('history_invalid_contract_url'))),
      );
      return;
    }

    String finalUrl = resolved;
    try {
      if (uri.pathSegments.isNotEmpty && uri.pathSegments.first == 'contracts') {
        final token = await getValidToken(ref);
        if (token != null && token.isNotEmpty) {
          uri = uri.replace(
            queryParameters: {
              ...uri.queryParameters,
              'token': token,
            },
          );
          finalUrl = uri.toString();
        }
      }
      
      if (!context.mounted) return;
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => PdfViewerScreen(
            url: finalUrl,
            title: context.tr('history_detail_view_contract'),
          ),
        ),
      );
    } catch (_) {
      if (!context.mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(context.tr('history_could_not_open_contract'))),
      );
    }
  }

  void _openFullScreenImage(BuildContext context, _MediaItem item) {
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => _FullScreenImagePage(
          url: item.url,
          label: item.label,
        ),
      ),
    );
  }

  // ── Shared helpers ──

  Widget _labeledRow(
    AppSemanticColors colors,
    String label,
    String value,
    IconData icon, {
    Color? valueColor,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Row(
        children: [
          Icon(icon, size: 16, color: colors.accent),
          const SizedBox(width: 10),
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: colors.secondaryText,
            ),
          ),
          const Spacer(),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.end,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w800,
                color: valueColor ?? colors.primaryText,
              ),
            ),
          ),
        ],
      ),
    );
  }

  // ── Formatting helpers (see [DateFormatter] in core/utils) ──
}

// ── Supporting widgets ──

class _StatusHero extends StatelessWidget {
  final bool isCompleted;
  final bool isCancelled;
  final bool isRejected;
  final String dateStr;

  const _StatusHero({
    required this.isCompleted,
    required this.isCancelled,
    required this.isRejected,
    required this.dateStr,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    Color bgColor;
    Color textColor;
    IconData icon;
    String label;

    if (isCompleted) {
      bgColor = Colors.green.withAlpha(26);
      textColor = Colors.green[800]!;
      icon = Icons.check_circle_rounded;
      label = context.tr('history_completed');
    } else if (isCancelled) {
      bgColor = colors.danger.withAlpha(26);
      textColor = colors.danger;
      icon = Icons.cancel_rounded;
      label = context.tr('history_cancelled');
    } else {
      bgColor = Colors.amber.withAlpha(26);
      textColor = Colors.amber[800]!;
      icon = Icons.do_disturb_alt_rounded;
      label = context.tr('history_rejected');
    }

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        children: [
          Icon(icon, size: 28, color: textColor),
          const SizedBox(width: 12),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w900,
                  color: textColor,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                dateStr,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: textColor.withAlpha(179),
                ),
              ),
            ],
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

  const _SectionCard({
    required this.title,
    required this.icon,
    required this.child,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(20),
        boxShadow: AppShadows.medium,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, size: 16, color: colors.accent),
              const SizedBox(width: 8),
              Text(
                title,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  color: colors.secondaryText,
                  letterSpacing: 0.5,
                ),
              ),
            ],
          ),
          const SizedBox(height: 16),
          child,
        ],
      ),
    );
  }
}

class _TimelineEntry {
  final IconData icon;
  final String label;
  final DateTime dateTime;
  final Color color;

  const _TimelineEntry({
    required this.icon,
    required this.label,
    required this.dateTime,
    required this.color,
  });
}

/// Media item displayed in the Proof section's thumbnail row.
class _MediaItem {
  final String label;
  final String url;

  const _MediaItem(this.label, this.url);
}

/// An 80px-tall photo thumbnail with a small label and tap-to-fullscreen.
class _PhotoThumbnail extends StatelessWidget {
  final _MediaItem item;
  final VoidCallback onTap;

  const _PhotoThumbnail({
    required this.item,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return GestureDetector(
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            item.label.toUpperCase(),
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w800,
              color: colors.secondaryText,
              letterSpacing: 0.5,
            ),
          ),
          const SizedBox(height: 6),
          Hero(
            tag: _proofHeroTag(item.label),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: Image.network(
                item.url,
                height: 80,
                width: double.infinity,
                fit: BoxFit.cover,
                errorBuilder: (_, _, _) => Container(
                  height: 80,
                  decoration: BoxDecoration(
                    color: colors.surface,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Center(
                    child: Icon(Icons.broken_image_outlined,
                        size: 20, color: colors.secondaryText),
                  ),
                ),
                loadingBuilder: (_, child, progress) =>
                    progress == null
                        ? child
                        : Container(
                            height: 80,
                            decoration: BoxDecoration(
                              color: colors.surface,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Center(
                              child: SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                    strokeWidth: 2),
                              ),
                            ),
                          ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Shared Hero tag for smooth proof-photo transitions.
String _proofHeroTag(String label) => 'proof_$label';

/// Full-screen page for inspecting a proof photo with pinch-to-zoom.
class _FullScreenImagePage extends StatelessWidget {
  final String url;
  final String label;

  const _FullScreenImagePage({
    required this.url,
    required this.label,
  });

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.close_rounded, color: Colors.white),
          onPressed: () => Navigator.pop(context),
        ),
        title: Text(
          label,
          style: const TextStyle(
            color: Colors.white,
            fontWeight: FontWeight.w700,
          ),
        ),
      ),
      body: Center(
        child: InteractiveViewer(
          minScale: 1.0,
          maxScale: 4.0,
          child: Hero(
            tag: _proofHeroTag(label),
            child: Image.network(
              url,
              fit: BoxFit.contain,
              errorBuilder: (_, _, _) => Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(Icons.broken_image_outlined,
                      size: 48, color: Colors.white54),
                  const SizedBox(height: 12),
                  Text(
                    context.tr('history_could_not_load_image'),
                    style: TextStyle(
                      color: Colors.white.withAlpha(179),
                      fontSize: 14,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Disabled placeholder shown when the contract PDF hasn't been generated yet.
/// Communicates that the document will appear once the trip is finalized.
class _ContractPlaceholder extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final colors = context.appColors;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: colors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: colors.outline.withAlpha(38)),
      ),
      child: Row(
        children: [
          Icon(Icons.picture_as_pdf_rounded,
              size: 24, color: colors.secondaryText.withAlpha(128)),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  context.tr('history_contract'),
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: colors.secondaryText,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  context.tr('history_contract_preparing'),
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: colors.secondaryText.withAlpha(153),
                  ),
                ),
              ],
            ),
          ),
          Icon(Icons.lock_outline_rounded,
              size: 16, color: colors.secondaryText.withAlpha(100)),
        ],
      ),
    );
  }
}

