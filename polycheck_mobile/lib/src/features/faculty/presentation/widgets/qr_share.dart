import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:qr_flutter/qr_flutter.dart';
import 'package:share_plus/share_plus.dart';

import '../../../../core/polycheck_core.dart';
import 'faculty_shell.dart';

/// The text sent with a shared class QR. Mirrors `qrShareText` in
/// `frontend/src/lib/share-qr.ts`.
String qrShareText({
  required String subjectName,
  required bool online,
  String? pin,
  String? code,
}) {
  final lines = <String>[
    'PolyCheck attendance: $subjectName',
    online
        ? 'Open PolyCheck, tap Scan and choose Upload QR image to use this '
              'picture.'
        : 'Open PolyCheck and tap Scan.',
    if (pin != null && pin.isNotEmpty) 'PIN: $pin',
    if (code != null && code.isNotEmpty)
      'Class code (if you cannot scan): $code',
  ];
  return lines.join('\n');
}

/// Whether the typed class code may go with a shared QR: always for online
/// classes, otherwise only when the professor allowed typing it.
bool shareIncludesCode(String token, {required bool online}) =>
    online || (decodeTokenPayload(token)?.allowCodeEntry ?? false);

/// Shares the QR as a picture plus its text through the phone's share menu,
/// where Messenger appears. Falls back to sharing the text alone.
Future<void> shareQrPicture(
  BuildContext context, {
  required String token,
  required String subjectName,
  required bool online,
  String? pin,
}) async {
  final text = qrShareText(
    subjectName: subjectName,
    online: online,
    pin: pin,
    code: shareIncludesCode(token, online: online)
        ? shortClassCode(token)
        : null,
  );
  try {
    final painter = QrPainter(
      data: token,
      version: QrVersions.auto,
      errorCorrectionLevel: QrErrorCorrectLevel.M,
      gapless: true,
      eyeStyle: const QrEyeStyle(
        eyeShape: QrEyeShape.square,
        color: Colors.black,
      ),
      dataModuleStyle: const QrDataModuleStyle(
        dataModuleShape: QrDataModuleShape.square,
        color: Colors.black,
      ),
    );
    final picture = await painter.toImageData(
      1024,
      format: ui.ImageByteFormat.png,
    );
    if (picture == null) throw StateError('No QR image');
    // A white margin so scanners and chat previews read it on dark themes.
    final bytes = await _withWhiteMargin(picture.buffer.asUint8List());
    final directory = await getTemporaryDirectory();
    final safe = subjectName
        .replaceAll(RegExp(r'[^A-Za-z0-9]+'), '-')
        .replaceAll(RegExp(r'^-|-$'), '');
    final name = 'polycheck-qr-${safe.isEmpty ? 'class' : safe}.png';
    final file = File('${directory.path}${Platform.pathSeparator}$name');
    await file.writeAsBytes(bytes, flush: true);
    await SharePlus.instance.share(
      ShareParams(
        files: [XFile(file.path, mimeType: 'image/png', name: name)],
        text: text,
        subject: '$subjectName attendance QR',
      ),
    );
  } catch (_) {
    if (context.mounted) {
      await sharePlainText(context, text, subject: '$subjectName class code');
    }
  }
}

Future<Uint8List> _withWhiteMargin(Uint8List png) async {
  final codec = await ui.instantiateImageCodec(png);
  final frame = await codec.getNextFrame();
  final image = frame.image;
  const margin = 64.0;
  final size = image.width + margin * 2;
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.drawRect(
    Rect.fromLTWH(0, 0, size, size),
    Paint()..color = Colors.white,
  );
  canvas.drawImage(image, const Offset(margin, margin), Paint());
  final framed = await recorder.endRecording().toImage(
    size.toInt(),
    size.toInt(),
  );
  final data = await framed.toByteData(format: ui.ImageByteFormat.png);
  return data!.buffer.asUint8List();
}
