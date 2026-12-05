import 'dart:convert';

import 'package:cryptography/dart.dart';

/// The short class code a professor copies or shares instead of the long
/// signed QR text, such as `K7MQ-2XPA`: the first 40 bits of SHA-256 of the
/// QR text in 32 characters with no look-alikes. Typing it needs internet
/// (the server finds it among the student's running classes). Mirrors
/// `shared/src/utils/short-class-code.ts` (parity test).
const String shortClassCodeAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const int shortClassCodeLength = 8;

/// The raw 8 characters, without the dash.
String shortClassCodeRaw(String token) {
  final digest = const DartSha256().hashSync(utf8.encode(token)).bytes;
  var bits = 0;
  for (var index = 0; index < 5; index += 1) {
    bits = (bits << 8) | digest[index];
  }
  final buffer = StringBuffer();
  for (var index = shortClassCodeLength - 1; index >= 0; index -= 1) {
    buffer.write(shortClassCodeAlphabet[(bits >> (index * 5)) & 31]);
  }
  return buffer.toString();
}

/// `K7MQ-2XPA`: the form shown, copied and shared.
String shortClassCode(String token) {
  final raw = shortClassCodeRaw(token);
  return '${raw.substring(0, 4)}-${raw.substring(4)}';
}

/// The 8 characters a student typed, or null when it is not a short code
/// (for example the long QR text).
String? normalizeShortClassCode(String input) {
  final cleaned = input.trim().toUpperCase().replaceAll(RegExp(r'[\s-]+'), '');
  if (cleaned.length != shortClassCodeLength) return null;
  for (final character in cleaned.split('')) {
    if (!shortClassCodeAlphabet.contains(character)) return null;
  }
  return cleaned;
}
