import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../../../core/models/attendance_export.dart';
import '../../../../core/polycheck_core.dart';

typedef _ReportPreview =
    Future<AttendanceExportPreview> Function(
      String range,
      AttendanceExportOptions options,
    );

final attendanceExportStorageProvider = Provider<FlutterSecureStorage>(
  (ref) => const FlutterSecureStorage(),
);

/// One attendance-report export choice: `format` is `csv`|`pdf`, `range` is
/// `7`|`30`|`all` (whole semester). Mirrors the web `AttendanceReportExport`
/// control.
class AttendanceReportChoice {
  const AttendanceReportChoice(this.format, this.range, [this.options]);

  final String format;
  final String range;
  final AttendanceExportOptions? options;
}

const List<(String, String)> attendanceReportRangeOptions = <(String, String)>[
  ('7', 'Last 7 days'),
  ('30', 'Last 30 days'),
  ('all', 'Whole semester'),
];

/// Choose the period and format, with optional section-specific preview.
Future<AttendanceReportChoice?> showAttendanceReportSheet(
  BuildContext context, {
  String? title,
  String? sectionId,
}) {
  return showCampusBottomSheet<AttendanceReportChoice>(
    context,
    title: title ?? 'Attendance report',
    maxHeight: MediaQuery.sizeOf(context).height * 0.8,
    child: sectionId == null
        ? const _AttendanceReportChoices()
        : Consumer(
            builder: (context, ref, _) => _AttendanceReportChoices(
              accountId: ref.watch(
                sessionProvider.select((state) => state.user?.id),
              ),
              storage: ref.watch(attendanceExportStorageProvider),
              loadPreview: (range, options) => ref
                  .read(docsApiProvider)
                  .sectionAttendancePreview(
                    sectionId,
                    range: range,
                    options: options,
                  ),
            ),
          ),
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
  const _AttendanceReportChoices({
    this.accountId,
    this.storage,
    this.loadPreview,
  });

  final String? accountId;
  final FlutterSecureStorage? storage;
  final _ReportPreview? loadPreview;

  @override
  State<_AttendanceReportChoices> createState() =>
      _AttendanceReportChoicesState();
}

class _AttendanceReportChoicesState extends State<_AttendanceReportChoices> {
  String _range = 'all';
  AttendanceExportOptions _options = defaultAttendanceExport;
  bool _customizing = false;
  bool _loadingDefault = false;
  bool _saving = false;
  String? _saveStatus;
  Timer? _previewDelay;
  Future<AttendanceExportPreview>? _preview;

  String? get _preferenceKey =>
      widget.accountId == null ? null : 'attendance-export:${widget.accountId}';

  @override
  void initState() {
    super.initState();
    _readDefault();
  }

  @override
  void didUpdateWidget(covariant _AttendanceReportChoices oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.accountId != widget.accountId) {
      _options = defaultAttendanceExport;
      _saveStatus = null;
      _saving = false;
      _readDefault();
      _refreshPreview();
    }
  }

  @override
  void dispose() {
    _previewDelay?.cancel();
    super.dispose();
  }

  Future<void> _readDefault() async {
    final key = _preferenceKey;
    _loadingDefault = key != null;
    if (key == null) return;
    AttendanceExportOptions? saved;
    try {
      final value = await widget.storage?.read(key: key);
      if (value != null) {
        saved = AttendanceExportOptions.fromJson(
          (jsonDecode(value) as Map).cast<String, dynamic>(),
        );
      }
    } catch (_) {
      // A missing or unreadable preference leaves the built-in options available.
    }
    if (!mounted || _preferenceKey != key) return;
    setState(() {
      _loadingDefault = false;
      _options = saved ?? _options;
      _refreshPreview();
    });
  }

  Future<void> _saveDefault() async {
    final key = _preferenceKey;
    final storage = widget.storage;
    if (key == null || storage == null) return;
    final options = _options;
    setState(() => _saving = true);
    String message;
    try {
      await storage.write(key: key, value: jsonEncode(options.toJson()));
      if (!mounted || _preferenceKey != key) return;
      message = 'Saved as your default on this device.';
    } catch (_) {
      message = 'Could not save the default on this device.';
    }
    if (!mounted || _preferenceKey != key) return;
    setState(() {
      _saving = false;
      _saveStatus = message;
    });
  }

  void _refreshPreview() {
    _previewDelay?.cancel();
    _preview = null;
    final load = widget.loadPreview;
    if (!_customizing || load == null) return;
    _previewDelay = Timer(const Duration(milliseconds: 180), () {
      if (!mounted) return;
      final preview = load(_range, _options);
      setState(() {
        _preview = preview;
      });
    });
  }

  void _changeOptions(AttendanceExportOptions value) {
    setState(() {
      _options = value;
      _saveStatus = null;
      _refreshPreview();
    });
  }

  /// The built-in choice needs nothing sent: it is what the server makes anyway.
  void _pick(String format) {
    final options = _options;
    final builtIn =
        options.layout == defaultAttendanceExport.layout &&
        options.details.length == defaultAttendanceExport.details.length &&
        options.details.containsAll(defaultAttendanceExport.details);
    Navigator.of(
      context,
    ).pop(AttendanceReportChoice(format, _range, builtIn ? null : options));
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'One row for each student and one column for each class.',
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
                  if (selected) {
                    setState(() {
                      _range = value;
                      _refreshPreview();
                    });
                  }
                },
                shape: const RoundedRectangleBorder(
                  borderRadius: BorderRadius.zero,
                ),
                visualDensity: VisualDensity.compact,
              ),
          ],
        ),
        if (widget.loadPreview != null) ...[
          const SizedBox(height: 12),
          DropdownButtonFormField<AttendanceExportLayout>(
            key: ValueKey<String>('attendance-layout-${_options.layout.wire}'),
            initialValue: _options.layout,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Class columns'),
            items: [
              for (final layout in AttendanceExportLayout.values)
                DropdownMenuItem(value: layout, child: Text(layout.label)),
            ],
            onChanged: _loadingDefault
                ? null
                : (layout) {
                    if (layout != null) {
                      _changeOptions(
                        AttendanceExportOptions(layout, _options.details),
                      );
                    }
                  },
          ),
          if (_options.layout == AttendanceExportLayout.week ||
              _options.layout == AttendanceExportLayout.weekDate)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text(
                'Week 1 starts on the Monday of the section’s first scheduled '
                'class.',
              ),
            ),
          const SizedBox(height: 4),
          TextButton.icon(
            onPressed: _loadingDefault
                ? null
                : () => setState(() {
                    _customizing = !_customizing;
                    _refreshPreview();
                  }),
            icon: Icon(_customizing ? Icons.expand_less : Icons.tune),
            label: Text(
              _customizing ? 'Hide options' : 'Preview and more options',
            ),
          ),
          if (_customizing) ..._customization(context),
        ],
        const SizedBox(height: 14),
        Row(
          children: [
            Expanded(
              child: CampusButton(
                key: const ValueKey<String>('attendance-export-csv'),
                label: 'Export CSV',
                icon: Icons.table_view_outlined,
                variant: CampusButtonVariant.outline,
                onPressed: _loadingDefault ? null : () => _pick('csv'),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: CampusButton(
                key: const ValueKey<String>('attendance-export-pdf'),
                label: 'Export PDF',
                icon: Icons.picture_as_pdf_outlined,
                onPressed: _loadingDefault ? null : () => _pick('pdf'),
              ),
            ),
          ],
        ),
      ],
    );
  }

  List<Widget> _customization(BuildContext context) => [
    Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        for (final (label, preset) in attendanceExportPresets)
          OutlinedButton(
            onPressed: () => _changeOptions(preset),
            child: Text(label),
          ),
      ],
    ),
    const SizedBox(height: 6),
    for (final detail in AttendanceExportDetail.values)
      CheckboxListTile(
        dense: true,
        contentPadding: EdgeInsets.zero,
        title: Text(detail.label),
        value: _options.details.contains(detail),
        onChanged: (checked) {
          final details = {..._options.details};
          if (checked == true) {
            details.add(detail);
          } else {
            details.remove(detail);
          }
          _changeOptions(AttendanceExportOptions(_options.layout, details));
        },
      ),
    const SizedBox(height: 8),
    Text('Report preview', style: Theme.of(context).textTheme.titleSmall),
    FutureBuilder<AttendanceExportPreview>(
      future: _preview,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return const Text('Loading preview…');
        }
        if (snapshot.hasError) {
          return Text(
            snapshot.error is ApiRequestError
                ? (snapshot.error! as ApiRequestError).message
                : 'Could not load the report preview.',
          );
        }
        return _ReportPreviewTable(
          preview: snapshot.requireData,
          summaryOnly: _options.layout == AttendanceExportLayout.summary,
        );
      },
    ),
    if (_preferenceKey != null)
      TextButton(
        onPressed: _saving ? null : _saveDefault,
        child: Text(_saving ? 'Saving…' : 'Save as my default'),
      ),
    if (_saveStatus != null) Text(_saveStatus!),
  ];
}

class _ReportPreviewTable extends StatelessWidget {
  const _ReportPreviewTable({required this.preview, required this.summaryOnly});

  final AttendanceExportPreview preview;
  final bool summaryOnly;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      const SizedBox(height: 6),
      Text(preview.title),
      for (final line in preview.context) Text(line),
      SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: DataTable(
          horizontalMargin: 8,
          columnSpacing: 16,
          columns: [
            for (final column in preview.columns)
              DataColumn(label: Text(column)),
          ],
          rows: [
            for (final row in preview.rows)
              DataRow(cells: [for (final cell in row) DataCell(Text(cell))]),
          ],
        ),
      ),
      Text(
        'Showing ${preview.rows.length} of ${preview.studentCount} students. '
        '${summaryOnly ? 'Report covers ${preview.meetingCount} class meetings.' : 'Showing ${preview.shownMeetings} of ${preview.meetingCount} meeting columns.'}',
      ),
      if (preview.legend.isNotEmpty) Text(preview.legend.join(' · ')),
      if (preview.notes.isNotEmpty) const Text('Class activity notes'),
      for (final note in preview.notes) Text(note),
      if (preview.signatureLines.isNotEmpty) const Text('PDF sign-off'),
      for (final line in preview.signatureLines) Text(line),
    ],
  );
}
