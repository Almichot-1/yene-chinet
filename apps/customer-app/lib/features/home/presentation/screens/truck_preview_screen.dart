import 'package:flutter/material.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import 'truck_type.dart';

class TruckPreviewScreen extends StatelessWidget {
  final TruckType truckType;

  const TruckPreviewScreen({super.key, required this.truckType});

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;

    return Scaffold(
      backgroundColor: appColors.pageBackground,
      appBar: AppBar(
        leading: IconButton(
          icon: Icon(Icons.arrow_back, color: appColors.accent),
          tooltip: MaterialLocalizations.of(context).backButtonTooltip,
          onPressed: () => Navigator.pop(context, false),
        ),
        title: Text(
          context.tr('truck.preview.title'),
          style: const TextStyle(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        centerTitle: true,
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24.0, vertical: 24.0),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Spacer(),
              Container(
                padding: const EdgeInsets.all(24),
                decoration: BoxDecoration(
                  color: appColors.surface,
                  borderRadius: BorderRadius.circular(32),
                  boxShadow: const [
                    BoxShadow(
                      color: Color.fromRGBO(0, 0, 0, 0.05),
                      blurRadius: 32,
                      offset: Offset(0, 12),
                    ),
                  ],
                ),
                child: Column(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(20),
                      child: Image.asset(
                        truckType.imagePath,
                        height: 200,
                        width: double.infinity,
                        fit: BoxFit.contain,
                      ),
                    ),
                    const SizedBox(height: 24),
                    Text(
                      _localizedTruckTitle(context),
                      style: TextStyle(
                        color: appColors.primaryText,
                        fontSize: 28,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      _localizedTruckSubtitle(context),
                      style: TextStyle(
                        color: appColors.secondaryText,
                        fontSize: 16,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              const Spacer(),
              ElevatedButton(
                onPressed: () {
                  Navigator.pop(context, true);
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: appColors.primaryAction,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 18),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
                child: Text(
                  context.tr('truck.preview.confirm'),
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              const SizedBox(height: 16),
              OutlinedButton(
                onPressed: () => Navigator.pop(context, false),
                style: OutlinedButton.styleFrom(
                  foregroundColor: appColors.secondaryText,
                  padding: const EdgeInsets.symmetric(vertical: 16),
                  side: BorderSide(color: appColors.outline, width: 1.4),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                  ),
                ),
                child: Text(
                  context.tr('truck.preview.chooseAnother'),
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    );
  }

  String _localizedTruckTitle(BuildContext context) {
    switch (truckType.id) {
      case 'pickup':
        return context.tr('truck.type.pickup');
      case 'mini':
        return context.tr('truck.type.mini');
      case 'medium':
        return context.tr('truck.type.medium');
      case 'heavy':
        return context.tr('truck.type.heavy');
      default:
        return truckType.title;
    }
  }

  String _localizedTruckSubtitle(BuildContext context) {
    switch (truckType.id) {
      case 'pickup':
        return context.tr('truck.type.pickup.subtitle');
      case 'mini':
        return context.tr('truck.type.mini.subtitle');
      case 'medium':
        return context.tr('truck.type.medium.subtitle');
      case 'heavy':
        return context.tr('truck.type.heavy.subtitle');
      default:
        return truckType.subtitle;
    }
  }
}
