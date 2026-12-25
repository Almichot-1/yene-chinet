import 'dart:typed_data';
import 'package:flutter/foundation.dart';
import 'package:image/image.dart' as img;

class ImageCompressor {
  /// Compresses the image and adds a watermark in a separate isolate.
  static Future<Uint8List> compressAndWatermark(Uint8List imageBytes) async {
    return compute(_compressAndWatermarkTask, imageBytes);
  }

  /// Compresses the image without watermark in a separate isolate.
  static Future<Uint8List> compressImage(Uint8List imageBytes) async {
    return compute(_compressTask, imageBytes);
  }

  /// The task that runs in the isolate for watermark.
  static Uint8List _compressAndWatermarkTask(Uint8List bytes) {
    // Decode the image
    img.Image? decodedImage = img.decodeImage(bytes);
    if (decodedImage == null) return bytes;

    // Add watermark
    final now = DateTime.now();
    final watermarkText = 'YeneChinet - ${now.toLocal().toString().split('.')[0]}';
    
    // Draw string using arial_24 or similar built-in font
    img.drawString(
      decodedImage,
      watermarkText,
      font: img.arial48,
      x: 20,
      y: decodedImage.height - 60,
      color: img.ColorRgb8(255, 255, 255),
    );

    // Compress to JPEG with quality 70
    final compressedBytes = img.encodeJpg(decodedImage, quality: 70);
    return Uint8List.fromList(compressedBytes);
  }

  /// The task that runs in the isolate for compression only.
  static Uint8List _compressTask(Uint8List bytes) {
    img.Image? decodedImage = img.decodeImage(bytes);
    if (decodedImage == null) return bytes;
    final compressedBytes = img.encodeJpg(decodedImage, quality: 70);
    return Uint8List.fromList(compressedBytes);
  }
}
