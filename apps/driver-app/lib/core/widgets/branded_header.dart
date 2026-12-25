import 'package:flutter/material.dart';
import '../theme/brand_colors.dart';

/// Wraps a header (e.g. [PageHeader]) so the dark-blue brand color extends up
/// behind the status bar. Put this as the FIRST child of a page body and set
/// the body's outer `SafeArea(top: false, ...)` so the header owns the top
/// inset.
class BrandedHeader extends StatelessWidget {
  final Widget child;

  const BrandedHeader({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: BrandColors.darkBlue,
      child: SafeArea(
        bottom: false,
        child: child,
      ),
    );
  }
}
