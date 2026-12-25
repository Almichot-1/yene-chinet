import 'package:flutter/material.dart';

import '../theme/app_theme_tokens.dart';

/// A compact label/value row used in detail and summary sections.
class InfoRow extends StatelessWidget {
  final String label;
  final String value;
  final AppSemanticColors colors;
  final bool isBold;
  final double labelWidth;

  const InfoRow({
    super.key,
    required this.label,
    required this.value,
    required this.colors,
    this.isBold = false,
    this.labelWidth = 100,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: labelWidth,
            child: Text(
              label,
              style: TextStyle(
                color: colors.secondaryText,
                fontSize: 13,
              ),
            ),
          ),
          Expanded(
            child: Text(
              value,
              style: TextStyle(
                color: colors.primaryText,
                fontSize: 14,
                fontWeight: isBold ? FontWeight.w800 : FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
