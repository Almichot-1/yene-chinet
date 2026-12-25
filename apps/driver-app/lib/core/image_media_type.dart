import 'package:http_parser/http_parser.dart';

/// Returns the detected [MediaType] for the given image bytes, or `null` when
/// the bytes do not match any known image signature.
///
/// Use this when the payload may legitimately not be an image, so unknown
/// content is left to the caller instead of being mislabelled.
MediaType? detectImageMediaType(List<int> bytes) {
  if (bytes.length >= 12 &&
      bytes[0] == 0x52 &&
      bytes[1] == 0x49 &&
      bytes[2] == 0x46 &&
      bytes[3] == 0x46 &&
      bytes[8] == 0x57 &&
      bytes[9] == 0x45 &&
      bytes[10] == 0x42 &&
      bytes[11] == 0x50) {
    return MediaType('image', 'webp');
  }
  if (bytes.length >= 8 &&
      bytes[0] == 0x89 &&
      bytes[1] == 0x50 &&
      bytes[2] == 0x4e &&
      bytes[3] == 0x47 &&
      bytes[4] == 0x0d &&
      bytes[5] == 0x0a &&
      bytes[6] == 0x1a &&
      bytes[7] == 0x0a) {
    return MediaType('image', 'png');
  }
  if (bytes.length >= 4 &&
      bytes[0] == 0x47 &&
      bytes[1] == 0x49 &&
      bytes[2] == 0x46 &&
      bytes[3] == 0x38) {
    return MediaType('image', 'gif');
  }
  if (bytes.length >= 3 &&
      bytes[0] == 0xff &&
      bytes[1] == 0xd8 &&
      bytes[2] == 0xff) {
    return MediaType('image', 'jpeg');
  }
  return null;
}

/// Resolves the [MediaType] for an upload that is always an image, defaulting
/// to JPEG when the bytes are unrecognised.
MediaType imageMediaTypeForBytes(List<int> bytes) =>
    detectImageMediaType(bytes) ?? MediaType('image', 'jpeg');