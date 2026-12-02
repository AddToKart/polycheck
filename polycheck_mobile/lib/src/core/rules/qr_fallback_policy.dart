import '../models/session.dart';

/// Whether a student may type or upload this class's QR code instead of
/// scanning it live.
///
/// Online classes always allow it (the code is shown on a shared screen). A
/// face-to-face class allows it only when its professor turned it on, which is
/// signed into the QR itself (`QRTokenPayload.allowCodeEntry`). The server
/// enforces the same rule.
bool codeEntryAllowed(QRTokenPayload payload) =>
    payload.mode == SessionMode.online || payload.allowCodeEntry;

/// What a student is told when a face-to-face class did not allow it.
const String codeEntryNotAllowedMessage =
    'Your professor did not allow typing or uploading the code for this class. '
    'Scan the QR code on the screen with the camera.';
