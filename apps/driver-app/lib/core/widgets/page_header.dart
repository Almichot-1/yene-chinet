import 'package:flutter/material.dart';
import '../localization/app_localizations.dart';
import '../theme/brand_colors.dart';

class PageHeader extends StatelessWidget {
  final String titleKey;
  final String? title;
  final VoidCallback? onBack;
  final bool showBack;
  final List<Widget>? actions;

  const PageHeader({
    super.key,
    required this.titleKey,
    this.title,
    this.onBack,
    this.showBack = true,
    this.actions,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      decoration: const BoxDecoration(
        color: BrandColors.darkBlue,
        boxShadow: [
          BoxShadow(
            color: Color.fromRGBO(0, 0, 0, 0.18),
            blurRadius: 24,
            offset: Offset(0, 10),
          ),
        ],
      ),
      child: Row(
        children: [
          if (showBack)
            IconButton(
              onPressed: onBack ?? () => Navigator.maybePop(context),
              tooltip: MaterialLocalizations.of(context).backButtonTooltip,
              icon: const Icon(Icons.arrow_back, color: BrandColors.orange),
            )
          else
            const SizedBox(width: 48),
          Expanded(
            child: Center(
              child: Text(
                title ?? context.tr(titleKey),
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 18,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
          if (actions != null)
            Row(
              mainAxisSize: MainAxisSize.min,
              children: actions!,
            )
          else
            const SizedBox(width: 48),
        ],
      ),
    );
  }
}
