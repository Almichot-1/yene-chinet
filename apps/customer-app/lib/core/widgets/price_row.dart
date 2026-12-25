import 'package:flutter/material.dart';

import '../theme/app_theme_tokens.dart';

/// A right-aligned label/amount row used in pricing breakdowns.
class PriceRow extends StatelessWidget {
  final AppSemanticColors colors;
  final String label;
  final String amount;

  const PriceRow({
    super.key,
    required this.colors,
    required this.label,
    required this.amount,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: TextStyle(color: colors.secondaryText, fontSize: 14),
        ),
        Text(
          amount,
          style: TextStyle(
            color: colors.primaryText,
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    );
  }
}
