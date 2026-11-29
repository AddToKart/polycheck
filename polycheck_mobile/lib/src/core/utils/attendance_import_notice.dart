/// Shown before a page is sent for AI reading. Mirrors
/// `shared/src/types/attendance-import.ts` word for word (parity test).
library;

const List<String> aiSheetNoticePoints = <String>[
  'The page image you prepare is sent to an AI service outside PolyCheck, which reads it into rows and columns.',
  'Anything visible in the image is sent. Cover or crop out signatures, grades and anything else attendance does not need.',
  'PolyCheck does not keep the image. The AI service handles it under its own rules, which PolyCheck does not control.',
  'AI reading can be wrong, even when both of its readings agree. Compare every page with the image before saving.',
];

const String aiSheetNoticeConfirmation =
    'I am allowed to send this page, and I covered what is not needed.';

/// The wording this build shows. The server refuses a reading when its own
/// notice is newer, so nobody agrees to text they have not seen.
const String aiSheetNoticeVersion = '2026-11-28';
