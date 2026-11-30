import 'package:flutter/material.dart';

import '../../../../core/models/attendance_import.dart';
import '../../../../core/polycheck_core.dart';
import '../../data/attendance_import_draft.dart';
import 'import_table_check.dart';

const int _listStep = 30;

/// Everything to confirm before saving: what each mark means, who each row is,
/// what differs from the system, and what still blocks saving.
class ImportReviewPanel extends StatefulWidget {
  const ImportReviewPanel({
    super.key,
    required this.draft,
    required this.preview,
    required this.checking,
    required this.saving,
    required this.error,
    required this.onChanged,
    required this.onFix,
    required this.onSave,
  });

  final ImportDraft draft;
  final ImportPreview? preview;
  final bool checking;
  final bool saving;
  final String? error;

  /// Called after the draft was changed.
  final VoidCallback onChanged;
  final ValueChanged<ImportProblem> onFix;
  final VoidCallback onSave;

  @override
  State<ImportReviewPanel> createState() => _ImportReviewPanelState();
}

class _ImportReviewPanelState extends State<ImportReviewPanel> {
  int _shownConflicts = _listStep;
  int _shownStudents = _listStep;

  ImportDraft get _draft => widget.draft;

  void _change(VoidCallback change) {
    change();
    widget.onChanged();
  }

  Future<void> _pickStudent(ImportRowResult row) async {
    final preview = widget.preview;
    if (preview == null) return;
    final choice = await showCampusBottomSheet<String>(
      context,
      title: row.fileName.isEmpty ? 'Choose the student' : row.fileName,
      child: _StudentPicker(candidates: row.candidates, roster: preview.roster),
    );
    if (choice == null || !mounted) return;
    _change(() => _draft.studentChoices[row.key] = choice);
  }

  Widget _title(String text) => Padding(
    padding: const EdgeInsets.only(top: 18, bottom: 6),
    child: Text(
      text,
      style: Theme.of(
        context,
      ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final preview = widget.preview;
    final text = Theme.of(context).textTheme;
    final muted = text.bodySmall?.copyWith(color: BrandTheme.of(context).muted);
    final missing = _draft.seenSymbols
        .where((entry) => !_draft.symbols.containsKey(entry.symbol))
        .length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _title('What each mark means'),
        Text(
          'Blank cells are always skipped. Signs such as / or X mean different things to different professors, so choose them yourself.'
          '${missing > 0 ? ' $missing still need a meaning.' : ''}',
          style: muted,
        ),
        for (final entry in _draft.seenSymbols)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: DropdownButtonFormField<String>(
              key: ValueKey<String>(
                'import-symbol-${entry.symbol}-${_draft.symbols[entry.symbol]}',
              ),
              initialValue: _draft.symbols[entry.symbol],
              isExpanded: true,
              hint: const Text('Choose…'),
              decoration: InputDecoration(
                labelText: '${entry.symbol}  (×${entry.count})',
                isDense: true,
              ),
              items: <DropdownMenuItem<String>>[
                for (final mark in attendanceImportMarkLabels.entries)
                  DropdownMenuItem<String>(
                    value: mark.key,
                    child: Text(mark.value),
                  ),
              ],
              onChanged: (value) {
                if (value != null) {
                  _change(() => _draft.symbols[entry.symbol] = value);
                }
              },
            ),
          ),
        if (widget.error != null)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Semantics(
              liveRegion: true,
              child: Text(
                widget.error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          ),
        if (widget.checking)
          Padding(
            padding: const EdgeInsets.only(top: 12),
            child: Row(
              children: <Widget>[
                const SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('Checking against your records…', style: muted),
                ),
              ],
            ),
          ),
        if (preview != null) ..._previewSections(preview),
        const SizedBox(height: 16),
        if (preview?.canSave ?? false)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              'Ready. They will be labelled "Imported by professor".',
              style: text.bodySmall,
            ),
          ),
        CampusButton(
          key: const ValueKey<String>('import-save'),
          label: widget.saving
              ? 'Saving…'
              : 'Save ${preview?.summary.writes ?? 0} '
                    '${preview?.summary.writes == 1 ? 'mark' : 'marks'}',
          icon: Icons.save_outlined,
          loading: widget.saving,
          onPressed:
              (preview?.canSave ?? false) && !widget.checking && !widget.saving
              ? widget.onSave
              : null,
        ),
      ],
    );
  }

  List<Widget> _previewSections(ImportPreview preview) {
    final text = Theme.of(context).textTheme;
    final muted = text.bodySmall?.copyWith(color: BrandTheme.of(context).muted);
    final names = <String, String>{
      for (final student in preview.roster) student.studentId: student.fullName,
    };
    final dates = <String, String>{
      for (final meeting in preview.meetings) meeting.key: meeting.date,
    };
    final conflicts = preview.cells.where((cell) => cell.isConflict).toList();
    final students = preview.rows
        .where(
          (row) =>
              row.status != 'matched' ||
              row.matchedBy == 'teacher' ||
              _draft.studentChoices.containsKey(row.key),
        )
        .toList();
    final untouched = preview.cells
        .where((cell) => cell.action == 'locked' || cell.action == 'blocked')
        .toList();
    final choosing = preview.meetings.where((m) => m.choices.isNotEmpty);
    final summary = preview.summary;

    return <Widget>[
      const SizedBox(height: 14),
      CampusCard(
        child: Text(
          '${summary.create + summary.fill} new marks\n'
          '${summary.update} changed to match the file\n'
          '${summary.same} already match\n'
          '${summary.newClasses} past classes to create (no QR)',
          style: text.bodyMedium,
        ),
      ),
      for (final meeting in choosing) ...<Widget>[
        _title('Which class on ${formatDisplayDate(meeting.date)}?'),
        Wrap(
          spacing: 8,
          children: <Widget>[
            for (final choice in meeting.choices)
              OutlinedButton(
                onPressed: () =>
                    _change(() => _draft.chooseSession(meeting.date, choice)),
                child: Text('${choice.startTime} to ${choice.endTime}'),
              ),
          ],
        ),
      ],
      if (students.isNotEmpty) ...<Widget>[
        _title('Students to confirm'),
        for (final row in students.take(_shownStudents))
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: CampusCard(
              padding: const EdgeInsets.all(10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Text(
                    row.fileName.isNotEmpty
                        ? row.fileName
                        : row.fileStudentNumber.isNotEmpty
                        ? row.fileStudentNumber
                        : row.fileEmail.isNotEmpty
                        ? row.fileEmail
                        : 'No name',
                    style: text.labelLarge,
                  ),
                  Text(
                    '${_draft.table(row.tableId)?.label ?? ''}, row ${row.rowIndex + 1}'
                    '${row.fileStudentNumber.isEmpty ? '' : ' · ${row.fileStudentNumber}'}',
                    style: muted,
                  ),
                  if (_draft.studentChoices[row.key] == 'skip')
                    Text('Skipped', style: text.bodySmall)
                  else if (_draft.studentChoices.containsKey(row.key))
                    Text(
                      'Is ${names[_draft.studentChoices[row.key]] ?? 'unknown'}',
                      style: text.bodySmall,
                    ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    children: <Widget>[
                      if (row.status == 'confirm' && row.student != null)
                        FilledButton(
                          onPressed: () => _change(
                            () => _draft.studentChoices[row.key] =
                                row.student!.studentId,
                          ),
                          child: Text('Yes, it is ${row.student!.fullName}'),
                        ),
                      OutlinedButton(
                        key: ValueKey<String>('import-student-${row.key}'),
                        onPressed: () => _pickStudent(row),
                        child: const Text('Choose student'),
                      ),
                      TextButton(
                        onPressed: () => _change(
                          () => _draft.studentChoices[row.key] = 'skip',
                        ),
                        child: const Text('Skip row'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        if (students.length > _shownStudents)
          TextButton(
            onPressed: () => setState(() => _shownStudents += _listStep),
            child: Text('Show more (${students.length - _shownStudents} left)'),
          ),
      ],
      if (conflicts.isNotEmpty) ...<Widget>[
        _title('Different from what the system has'),
        Text(
          'The system\'s mark is kept unless you choose the file.',
          style: muted,
        ),
        if (summary.noCheckInConflicts > 0)
          SwitchListTile(
            key: const ValueKey<String>('import-no-check-in'),
            contentPadding: EdgeInsets.zero,
            title: Text(
              'Use the file for the ${summary.noCheckInConflicts} '
              '${summary.noCheckInConflicts == 1 ? 'mark' : 'marks'} where the student is absent only because they never checked in (for example, no phone).',
              style: text.bodyMedium,
            ),
            value: _draft.useFileForNoCheckIn,
            onChanged: (value) =>
                _change(() => _draft.useFileForNoCheckIn = value),
          ),
        for (final cell in conflicts.take(_shownConflicts))
          CheckboxListTile(
            key: ValueKey<String>('import-conflict-${cell.key}'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            dense: true,
            title: Text(names[cell.studentId] ?? ''),
            subtitle: Text(
              '${dates[cell.meetingKey] ?? ''}: system ${attendanceImportStatusLabel(cell.currentStatus)}, '
              'file ${attendanceImportStatusLabel(cell.mark)}'
              '${cell.noCheckIn ? ' · never checked in' : ''}\n'
              '${cell.action == 'update' ? 'Using the file' : 'Keeping the system\'s mark'}',
            ),
            value: cell.action == 'update',
            onChanged: (value) => _change(
              () => _draft.conflictChoices[cell.key] = (value ?? false)
                  ? 'use_file'
                  : 'keep',
            ),
          ),
        if (conflicts.length > _shownConflicts)
          TextButton(
            onPressed: () => setState(() => _shownConflicts += _listStep),
            child: Text(
              'Show more (${conflicts.length - _shownConflicts} left)',
            ),
          ),
      ],
      if (untouched.isNotEmpty)
        ExpansionTile(
          tilePadding: EdgeInsets.zero,
          title: Text(
            '${untouched.length} marks will not be changed',
            style: text.titleSmall,
          ),
          children: <Widget>[
            for (final cell in untouched.take(100))
              Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  '${names[cell.studentId] ?? ''}, ${dates[cell.meetingKey] ?? ''}: ${cell.reason ?? ''}',
                  style: text.bodySmall,
                ),
              ),
          ],
        ),
      if (preview.notInFile.isNotEmpty)
        ExpansionTile(
          tilePadding: EdgeInsets.zero,
          title: Text(
            '${preview.notInFile.length} enrolled students are not in the file. Nothing is recorded for them.',
            style: text.titleSmall,
          ),
          children: <Widget>[
            Align(
              alignment: Alignment.centerLeft,
              child: Text(
                preview.notInFile.map((s) => s.fullName).join('; '),
                style: text.bodySmall,
              ),
            ),
          ],
        ),
      if (preview.warnings.isNotEmpty) ...<Widget>[
        _title('Please check'),
        for (final warning in preview.warnings)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: ImportNotice(message: warning),
          ),
      ],
      if (preview.problems.isNotEmpty) ...<Widget>[
        _title(
          'Fix ${preview.problems.length == 1 ? 'this' : 'these'} before saving',
        ),
        CampusCard(
          borderColor: Theme.of(context).colorScheme.error,
          padding: const EdgeInsets.all(10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              for (final problem in preview.problems.take(40))
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 4),
                        child: Text(problem.message, style: text.bodySmall),
                      ),
                    ),
                    if (problem.tableId != null &&
                        problem.code != 'row_needs_student')
                      TextButton(
                        onPressed: () => widget.onFix(problem),
                        child: const Text('Go to it'),
                      ),
                  ],
                ),
              if (preview.problems.length > 40)
                Text(
                  'And ${preview.problems.length - 40} more.',
                  style: text.bodySmall,
                ),
            ],
          ),
        ),
      ],
    ];
  }
}

/// Searches the section's students, with the likely ones first.
class _StudentPicker extends StatefulWidget {
  const _StudentPicker({required this.candidates, required this.roster});

  final List<ImportStudentRef> candidates;
  final List<ImportStudentRef> roster;

  @override
  State<_StudentPicker> createState() => _StudentPickerState();
}

class _StudentPickerState extends State<_StudentPicker> {
  final TextEditingController _search = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final likely = widget.candidates.map((s) => s.studentId).toSet();
    final needle = _query.trim().toLowerCase();
    final all = <ImportStudentRef>[
      ...widget.candidates,
      ...widget.roster.where((s) => !likely.contains(s.studentId)),
    ].where((s) => needle.isEmpty || s.label.toLowerCase().contains(needle));
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        CampusTextField(
          controller: _search,
          label: 'Search',
          hint: 'Name or student number',
          prefixIcon: Icons.search,
          onChanged: (value) => setState(() => _query = value),
        ),
        for (final student in all.take(60))
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            title: Text(student.fullName),
            subtitle: Text(
              '${student.studentNumber ?? 'no number'}'
              '${likely.contains(student.studentId) ? ' · likely' : ''}',
            ),
            onTap: () => Navigator.of(context).pop(student.studentId),
          ),
        const Divider(),
        ListTile(
          dense: true,
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.block, size: 18),
          title: const Text('Skip this row'),
          onTap: () => Navigator.of(context).pop('skip'),
        ),
      ],
    );
  }
}
