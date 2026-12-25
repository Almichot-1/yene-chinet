import 'dart:math' as math;

import 'package:flutter/material.dart';
import '../../../../core/theme/app_theme_tokens.dart';
import '../../../../core/localization/app_localizations.dart';
import '../../models/shipment_flow_step.dart';

class ShipmentStepper extends StatelessWidget {
  final ShipmentFlowStep currentStep;

  const ShipmentStepper({
    super.key,
    required this.currentStep,
  });

  @override
  Widget build(BuildContext context) {
    final appColors = context.appColors;
    final pendingColor = Color.lerp(appColors.primaryAction, Colors.white, 0.72)!;
    final steps = ShipmentFlowStep.values;

    return Container(
      padding: const EdgeInsets.symmetric(vertical: 16.0, horizontal: 8.0),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: List.generate(steps.length * 2 - 1, (index) {
          if (index.isOdd) {
            final stepIndex = index ~/ 2;
            final isCompleted = stepIndex < currentStep.index;
            return Expanded(
              child: Padding(
                padding: const EdgeInsets.only(top: 14.0),
                child: isCompleted
                    ? Container(height: 2, color: appColors.primaryAction)
                    : CustomPaint(
                        painter: _DashedLinePainter(
                          color: pendingColor,
                          strokeWidth: 2,
                          dashWidth: 4,
                          dashGap: 3,
                        ),
                        size: const Size(double.infinity, 2),
                      ),
              ),
            );
          } else {
            final stepIndex = index ~/ 2;
            final step = steps[stepIndex];
            final isActive = stepIndex == currentStep.index;
            final isCompleted = stepIndex < currentStep.index;

            Color nodeColor;
            if (isActive || isCompleted) {
              nodeColor = appColors.primaryAction;
            } else {
              nodeColor = pendingColor;
            }

            return SizedBox(
              width: 50,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 28,
                    height: 28,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: isActive
                          ? appColors.surfaceVariant
                          : Colors.transparent,
                      border: Border.all(
                        color: nodeColor,
                        width: 2,
                      ),
                    ),
                    child: isCompleted
                        ? Icon(
                            Icons.check,
                            size: 16,
                            color: nodeColor,
                          )
                        : isActive
                            ? Center(
                                child: Container(
                                  width: 12,
                                  height: 12,
                                  decoration: BoxDecoration(
                                    color: nodeColor,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                              )
                            : const SizedBox(),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    context.tr(step.titleKey),
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    style: TextStyle(
                      color: isActive || isCompleted
                          ? appColors.primaryText
                          : appColors.secondaryText,
                      fontSize: 9,
                      fontWeight: isActive ? FontWeight.w700 : FontWeight.normal,
                    ),
                  ),
                ],
              ),
            );
          }
        }),
      ),
    );
  }
}

class _DashedLinePainter extends CustomPainter {
  final Color color;
  final double strokeWidth;
  final double dashWidth;
  final double dashGap;

  _DashedLinePainter({
    required this.color,
    this.strokeWidth = 2,
    this.dashWidth = 4,
    this.dashGap = 3,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = strokeWidth
      ..style = PaintingStyle.stroke;

    double startX = 0;
    while (startX < size.width) {
      final endX = math.min(startX + dashWidth, size.width);
      canvas.drawLine(
        Offset(startX, size.height / 2),
        Offset(endX, size.height / 2),
        paint,
      );
      startX += dashWidth + dashGap;
    }
  }

  @override
  bool shouldRepaint(covariant _DashedLinePainter oldDelegate) =>
      oldDelegate.color != color ||
      oldDelegate.strokeWidth != strokeWidth ||
      oldDelegate.dashWidth != dashWidth ||
      oldDelegate.dashGap != dashGap;
}
