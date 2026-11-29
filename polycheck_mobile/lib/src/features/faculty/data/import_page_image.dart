import 'dart:convert';
import 'dart:isolate';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:image/image.dart' as img;

import '../../../core/models/attendance_import.dart';

/// Preparing a page before it can leave this phone: turn it, crop it and cover
/// what attendance does not need. Re-encoding also drops the hidden camera
/// data, including where a photo was taken. Mirrors
/// `frontend/src/lib/attendance-import/page-image.ts`.

class ImportPageException implements Exception {
  const ImportPageException(this.message);

  final String message;

  @override
  String toString() => message;
}

/// Fractions of the picture as it is currently turned.
class ImportBox {
  const ImportBox(this.x, this.y, this.width, this.height);

  final double x;
  final double y;
  final double width;
  final double height;

  /// Where the box lands after the picture turns a quarter clockwise.
  ImportBox turned() => ImportBox(_clamp(1 - y - height), x, height, width);
}

double _clamp(double value) => value.clamp(0.0, 1.0);

/// A drag that stops just short of an edge means the edge. Without this, a
/// finger that starts a hair inside the picture leaves a visible strip of
/// whatever was being covered.
const double _edgeSnap = 0.02;

double _toEdge(double value) {
  final inside = _clamp(value);
  if (inside < _edgeSnap) return 0;
  return inside > 1 - _edgeSnap ? 1 : inside;
}

/// A box from two corners of a drag, or null when too small to be meant.
ImportBox? importBoxFromDrag(
  ({double x, double y}) from,
  ({double x, double y}) to,
) {
  final x = _toEdge(math.min(from.x, to.x));
  final y = _toEdge(math.min(from.y, to.y));
  final width = _toEdge(math.max(from.x, to.x)) - x;
  final height = _toEdge(math.max(from.y, to.y)) - y;
  return width >= 0.01 && height >= 0.01
      ? ImportBox(x, y, width, height)
      : null;
}

class ImportPageEdits {
  const ImportPageEdits({
    this.quarterTurns = 0,
    this.crop,
    this.covers = const <ImportBox>[],
  });

  final int quarterTurns;
  final ImportBox? crop;
  final List<ImportBox> covers;

  bool get hasBoxes => crop != null || covers.isNotEmpty;

  ImportPageEdits turned() => ImportPageEdits(
    quarterTurns: (quarterTurns + 1) % 4,
    crop: crop?.turned(),
    covers: covers.map((box) => box.turned()).toList(),
  );

  ImportPageEdits covering(ImportBox box) => ImportPageEdits(
    quarterTurns: quarterTurns,
    crop: crop,
    covers: <ImportBox>[...covers, box],
  );

  ImportPageEdits cropped(ImportBox box) =>
      ImportPageEdits(quarterTurns: quarterTurns, crop: box, covers: covers);

  /// Removes the last cover, then the crop.
  ImportPageEdits undone() => covers.isNotEmpty
      ? ImportPageEdits(
          quarterTurns: quarterTurns,
          crop: crop,
          covers: covers.sublist(0, covers.length - 1),
        )
      : ImportPageEdits(quarterTurns: quarterTurns);
}

/// A page kept as upright pixels, ready to edit.
class ImportPageSource {
  const ImportPageSource({
    required this.bytes,
    required this.width,
    required this.height,
  });

  /// JPEG bytes with the camera rotation already applied.
  final Uint8List bytes;
  final int width;
  final int height;
}

const int _editingLongSide = 3000;

img.Image _fit(img.Image source, int longSide) {
  final largest = math.max(source.width, source.height);
  if (largest <= longSide) return source;
  final scale = longSide / largest;
  return img.copyResize(
    source,
    width: math.max(1, (source.width * scale).round()),
    height: math.max(1, (source.height * scale).round()),
    interpolation: img.Interpolation.average,
  );
}

ImportPageSource prepareImportSourceSync(Uint8List input) {
  final decoded = img.decodeImage(input);
  if (decoded == null) {
    throw const ImportPageException(
      'This picture could not be opened. Use a JPG, PNG or WebP picture.',
    );
  }
  final upright = _fit(img.bakeOrientation(decoded), _editingLongSide)
    ..exif = img.ExifData();
  return ImportPageSource(
    bytes: Uint8List.fromList(img.encodeJpg(upright, quality: 92)),
    width: upright.width,
    height: upright.height,
  );
}

/// Opens a picked photo, off the UI thread.
Future<ImportPageSource> prepareImportSource(Uint8List input) =>
    Isolate.run(() => prepareImportSourceSync(input));

/// Longest side and JPEG quality, tried in order until small enough to send.
const List<(int, int)> _steps = <(int, int)>[
  (AttendanceImportLimits.imageLongSide, 86),
  (AttendanceImportLimits.imageLongSide, 74),
  (1800, 72),
  (1500, 66),
];

/// The exact picture that would be sent: turned, covered, cropped, compressed.
Uint8List renderImportPageSync(ImportPageSource source, ImportPageEdits edits) {
  final decoded = img.decodeImage(source.bytes);
  if (decoded == null) {
    throw const ImportPageException('This picture could not be opened.');
  }
  var page = edits.quarterTurns == 0
      ? decoded
      : img.copyRotate(decoded, angle: 90 * edits.quarterTurns);
  // Covered areas are painted over before cropping, so what is hidden is gone
  // from the pixels.
  for (final box in edits.covers) {
    final x1 = (box.x * page.width).floor();
    final y1 = (box.y * page.height).floor();
    img.fillRect(
      page,
      x1: x1,
      y1: y1,
      x2: math.min(page.width - 1, ((box.x + box.width) * page.width).ceil()),
      y2: math.min(
        page.height - 1,
        ((box.y + box.height) * page.height).ceil(),
      ),
      color: img.ColorRgb8(0, 0, 0),
    );
  }
  final crop = edits.crop;
  if (crop != null) {
    page = img.copyCrop(
      page,
      x: (crop.x * page.width).round(),
      y: (crop.y * page.height).round(),
      width: math.max(1, (crop.width * page.width).round()),
      height: math.max(1, (crop.height * page.height).round()),
    );
  }
  page.exif = img.ExifData();
  for (final (longSide, quality) in _steps) {
    final encoded = img.encodeJpg(_fit(page, longSide), quality: quality);
    if (encoded.length <= AttendanceImportLimits.imageBytes) {
      return Uint8List.fromList(encoded);
    }
  }
  throw const ImportPageException(
    'This page is too large to send. Crop closer to the table.',
  );
}

Future<Uint8List> renderImportPage(
  ImportPageSource source,
  ImportPageEdits edits,
) => Isolate.run(() => renderImportPageSync(source, edits));

String jpegDataUrl(Uint8List bytes) =>
    'data:image/jpeg;base64,${base64Encode(bytes)}';

Uint8List dataUrlBytes(String dataUrl) =>
    base64Decode(dataUrl.substring(dataUrl.indexOf(',') + 1));
