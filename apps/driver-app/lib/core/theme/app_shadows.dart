import 'package:flutter/material.dart';

class AppShadows {
  // Prominent shadow for dialogs, bottom sheets, elevated cards (elevation ≈ 8)
  static const List<BoxShadow> heavy = [
    BoxShadow(
      color: Color.fromRGBO(0, 0, 0, 0.15),
      blurRadius: 24,
      spreadRadius: 0,
      offset: Offset(0, 8),
    ),
  ];

  // Medium shadow for cards and surfaced containers (elevation ≈ 4)
  static const List<BoxShadow> medium = [
    BoxShadow(
      color: Color.fromRGBO(0, 0, 0, 0.10),
      blurRadius: 16,
      spreadRadius: 0,
      offset: Offset(0, 4),
    ),
  ];

  // Light shadow for compact cards and small elements (elevation ≈ 1)
  static const List<BoxShadow> light = [
    BoxShadow(
      color: Color.fromRGBO(0, 0, 0, 0.05),
      blurRadius: 6,
      spreadRadius: 0,
      offset: Offset(0, 2),
    ),
  ];
}
