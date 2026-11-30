import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';

/// One attendance-report export choice: `format` is `csv`|`pdf`, `range` is
/// `7`|`30`|`all` (whole semester). Mirrors the web `AttendanceReportExport`
/// control.
class AttendanceReportChoice {
  const AttendanceReportChoice(this.format, this.range);

  final String format;
  final String range;
}

const List<(String, String)> attendanceReportRangeOptions = <(String, String)>[
  ('7', 'Last 7 days'),
  ('30', 'Last 30 days'),
  ('all', 'Whole semester'),
];

/// Range + format picker for the section attendance report: per-date rows and
/// each student's attendance calculations, with no timestamps. The caller
/// performs the download and share with the returned choice.
Future<AttendanceReportChoice?> showAttendanceReportSheet(
  BuildContext context, {
  String? title,
}) {
  return showCampusBottomSheet<AttendanceReportChoice>(
    context,
    title: title ?? 'Attendance report',
    child: const _AttendanceReportChoices(),
  );
}

/// Chooser for one session's downloads: `csv` or `pdf` (every student with
/// their status and check-in timestamp), or `form` (its Class Monitoring Form).
Future<String?> showSessionExportSheet(BuildContext context, {String? title}) {
  return showCampusBottomSheet<String>(
    context,
    title: title ?? 'Attendance export',
    child: Builder(
      builder: (sheetContext) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Every student with their status and check-in timestamp for '
            'this class meeting.',
            style: Theme.of(sheetContext).textTheme.bodySmall?.copyWith(
              color: BrandTheme.of(sheetContext).muted,
            ),
          ),
          const SizedBox(height: 12),
          CampusButton(
            key: const ValueKey<String>('session-export-csv'),
            label: 'Export CSV',
            icon: Icons.table_view_outlined,
            variant: CampusButtonVariant.outline,
            onPressed: () => Navigator.of(sheetContext).pop('csv'),
          ),
          const SizedBox(height: 8),
          CampusButton(
            key: const ValueKey<String>('session-export-pdf'),
            label: 'Export PDF',
            icon: Icons.picture_as_pdf_outlined,
            onPressed: () => Navigator.of(sheetContext).pop('pdf'),
          ),
          const SizedBox(height: 8),
          CampusButton(
            key: const ValueKey<String>('session-export-form'),
            label: 'Class monitoring form',
            icon: Icons.assignment_outlined,
            variant: CampusButtonVariant.outline,
            onPressed: () => Navigator.of(sheetContext).pop('form'),
          ),
        ],
      ),
    ),
  );
}

class _AttendanceReportChoices extends StatefulWidget {
  const _AttendanceReportChoices();

  @override
  State<_AttendanceReportChoices> createState() =>
      _AttendanceReportChoicesState();
}

class _AttendanceReportChoicesState extends State<_AttendanceReportChoices> {
  String _range = '7';

  void _pick(String format) =>
      Navigator.of(context).pop(AttendanceReportChoice(format, _range));

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Rows carry the class date and each student\'s attendance '
          'totals — no timestamps.',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
        ),
        const SizedBox(height: 12),
        Text(
          'RANGE',
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            color: tokens.muted,
            fontWeight: FontWeight.w800,
            letterSpacing: 0.8,
          ),
        ),
        const SizedBox(height: 6),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final (value, label) in attendanceReportRangeOptions)
              ChoiceChip(
                key: ValueKey<String>('attendance-range-$value'),
                label: Text(label),
                selected: _range == value,
                onSelected: (selected) {
                  if (selected) setState(() => _range = value);
                },
                shape: const RoundedRectangleBorder(
                  borderRadius: BorderRadius.zero,
                ),
                visualDensity: VisualDensity.compact,
              ),
          ],
        ),
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: CampusButton(
                key: const ValueKey<String>('attendance-export-csv'),
                label: 'Export CSV',
                icon: Icons.table_view_outlined,
                variant: CampusButtonVariant.outline,
                onPressed: () => _pick('csv'),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: CampusButton(
                key: const ValueKey<String>('attendance-export-pdf'),
                label: 'Export PDF',
                icon: Icons.picture_as_pdf_outlined,
                onPressed: () => _pick('pdf'),
              ),
            ),
          ],
        ),
      ],
    );
  }
}
