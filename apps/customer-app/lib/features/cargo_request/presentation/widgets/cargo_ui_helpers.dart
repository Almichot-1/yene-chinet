import 'package:flutter/material.dart';
import '../../../../../core/theme/app_theme_tokens.dart';

// Builds a card container with consistent styling.
Widget buildCard({required BuildContext context, required Widget child}) {
  final appColors = context.appColors;
  return Container(
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      color: appColors.surface,
      borderRadius: BorderRadius.circular(24),
      boxShadow: const [
        BoxShadow(
          color: Color.fromRGBO(0, 0, 0, 0.06),
          blurRadius: 24,
          offset: Offset(0, 10),
        ),
      ],
    ),
    child: child,
  );
}

// Builds a section title text widget.
Widget buildSectionTitle(BuildContext context, String title) {
  final appColors = context.appColors;
  return Text(
    title,
    style: TextStyle(
      color: appColors.primaryText,
      fontSize: 16,
    ),
  );
}
