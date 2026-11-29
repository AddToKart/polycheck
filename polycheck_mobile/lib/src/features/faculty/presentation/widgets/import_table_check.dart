import 'package:flutter/material.dart';

import '../../../../core/models/attendance_import.dart';
import '../../../../core/polycheck_core.dart';
import '../../data/attendance_import_draft.dart';
import '../../data/import_page_image.dart';

const int _rowsPerPage = 20;
const double _cellWidth = 112;
const double _labelWidth = 104;
const double _headerHeight = 92;
const double _rowHeight = 56;

/// One sheet or page: its picture, what each column means, the date of every
/// attendance column, and every cell. Tap a cell to correct it.
class ImportTableCheck extends StatefulWidget {
  const ImportTableCheck({
    super.key,
    required this.draft,
    required this.table,
    required this.problems,
    required this.onChanged,
    required this.onHeaderRow,
  });

  final ImportDraft draft;
  final ImportDraftTable table;
  final List<ImportProblem> problems;

  /// Called after the draft was changed.
  final VoidCallback onChanged;
  final ValueChanged<int> onHeaderRow;

  @override
  State<ImportTableCheck> createState() => _ImportTableCheckState();
}

class _ImportTableCheckState extends State<ImportTableCheck> {
  int _page = 1;
  bool _onlyFlagged = false;

  ImportDraftTable get _table => widget.table;

  Set<String> get _flagged => <String>{
    for (final problem in widget.problems)
      if (problem.rowIndex != null)
        '${problem.rowIndex}:${problem.column ?? '*'}',
  };

  bool _isBad(int row, int column, Set<String> flagged) =>
      _table.cell(row, column).contains(attendanceImportUnclear) ||
      flagged.contains('$row:$column') ||
      flagged.contains('$row:*');

  void _change(VoidCallback change) {
    change();
    widget.onChanged();
    if (mounted) setState(() {});
  }

  Future<void> _editCell(int row, int column) async {
    final unclear = _table.unclearAt(row, column);
    final value = await showDialog<String>(
      context: context,
      builder: (dialogContext) => _CellDialog(
        title: 'Row ${row + 1}, ${_table.headingOf(column)}',
        initial: _table.cell(row, column),
        readings: unclear?.readings,
      ),
    );
    if (value == null || !mounted) return;
    _change(() => _table.setCell(row, column, value.trim()));
  }

  Future<void> _pickRole(int column) async {
    final current = importColumnRole(_table.layout, column);
    final role = await showCampusBottomSheet<String>(
      context,
      title: 'What is "${_table.headingOf(column)}"?',
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          for (final entry in importColumnRoleLabels.entries)
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(entry.value),
              trailing: entry.key == current ? const Icon(Icons.check) : null,
              onTap: () => Navigator.of(context).pop(entry.key),
            ),
        ],
      ),
    );
    if (role == null || !mounted) return;
    _change(
      () => _table.layout = setImportColumnRole(
        _table.layout,
        column,
        role,
        widget.draft.blankSlot(),
      ),
    );
  }

  Future<void> _pickDate(int column, int index, List<ImportSlot> slots) async {
    final today = DateTime.now();
    final current = DateTime.tryParse(slots[index].date);
    final picked = await showDatePicker(
      context: context,
      initialDate: current == null || current.isAfter(today) ? today : current,
      firstDate: DateTime(today.year - 1, today.month),
      lastDate: today,
    );
    if (picked == null || !mounted) return;
    _setSlot(
      column,
      index,
      slots,
      widget.draft.slotWithDate(slots[index], picked),
    );
  }

  Future<void> _pickTime(
    int column,
    int index,
    List<ImportSlot> slots, {
    required bool start,
  }) async {
    final text = start ? slots[index].startTime : slots[index].endTime;
    final parts = text.split(':');
    final picked = await showTimePicker(
      context: context,
      initialTime: parts.length == 2
          ? TimeOfDay(
              hour: int.tryParse(parts[0]) ?? 9,
              minute: int.tryParse(parts[1]) ?? 0,
            )
          : const TimeOfDay(hour: 9, minute: 0),
      builder: (context, child) => MediaQuery(
        data: MediaQuery.of(context).copyWith(alwaysUse24HourFormat: true),
        child: child!,
      ),
    );
    if (picked == null || !mounted) return;
    final value =
        '${picked.hour.toString().padLeft(2, '0')}:'
        '${picked.minute.toString().padLeft(2, '0')}';
    // A typed time means a different class from the one picked earlier.
    final next = ImportSlot(
      date: slots[index].date,
      startTime: start ? value : slots[index].startTime,
      endTime: start ? slots[index].endTime : value,
    );
    _setSlot(column, index, slots, next);
  }

  void _setSlot(
    int column,
    int index,
    List<ImportSlot> slots,
    ImportSlot next,
  ) => _setSlots(column, <ImportSlot>[
    for (var i = 0; i < slots.length; i++) i == index ? next : slots[i],
  ]);

  void _setSlots(int column, List<ImportSlot> slots) => _change(
    () => _table.layout = setImportSlots(_table.layout, column, slots),
  );

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final flagged = _flagged;
    final columns = List<int>.generate(_table.columnCount, (i) => i);
    var rows = _table.bodyRows.toList();
    if (_onlyFlagged) {
      rows = rows
          .where((row) => columns.any((c) => _isBad(row, c, flagged)))
          .toList();
    }
    final paged = ListPage<int>(rows, _page, size: _rowsPerPage);
    final shown = paged.items;
    final unclear = _table.unclearLeft;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        for (final warning in _table.warnings)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: ImportNotice(message: warning),
          ),
        if (_table.imageDataUrl != null) ...<Widget>[
          Text(
            widget.draft.isScan ? 'The picture that was read' : 'The page',
            style: text.labelLarge,
          ),
          const SizedBox(height: 4),
          _ZoomableImage(dataUrl: _table.imageDataUrl!),
          const SizedBox(height: 12),
        ],
        DropdownButtonFormField<int>(
          key: ValueKey<String>(
            'import-header-${_table.id}-${_table.layout.headerRow}',
          ),
          initialValue: _table.layout.headerRow < 25
              ? _table.layout.headerRow
              : -1,
          isExpanded: true,
          decoration: const InputDecoration(
            labelText: 'Headings are in',
            isDense: true,
          ),
          items: <DropdownMenuItem<int>>[
            const DropdownMenuItem<int>(value: -1, child: Text('no row')),
            for (var i = 0; i < _table.rows.length && i < 25; i++)
              DropdownMenuItem<int>(
                value: i,
                child: Text(
                  'row ${i + 1}: ${_table.rows[i].where((v) => v.isNotEmpty).take(3).join(', ')}',
                  overflow: TextOverflow.ellipsis,
                ),
              ),
          ],
          onChanged: (value) {
            if (value != null) widget.onHeaderRow(value);
          },
        ),
        const SizedBox(height: 8),
        if (unclear > 0)
          ImportNotice(
            message:
                '$unclear unclear ${unclear == 1 ? 'cell' : 'cells'}: tap it and type what the sheet shows, or clear it to skip.',
          ),
        if (unclear > 0 || flagged.isNotEmpty)
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            dense: true,
            title: const Text('Show only rows that need attention'),
            value: _onlyFlagged,
            onChanged: (value) => setState(() {
              _onlyFlagged = value;
              _page = 1;
            }),
          ),
        Text(
          'Tap a heading to set what the column holds. Tap a cell to correct it.',
          style: text.bodySmall?.copyWith(color: tokens.muted),
        ),
        const SizedBox(height: 6),
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            // Stays put while the marks scroll sideways, so a mark can always
            // be matched to its student.
            SizedBox(
              width: _labelWidth,
              child: Table(
                border: TableBorder.all(color: tokens.borderSubtle),
                children: <TableRow>[
                  TableRow(
                    decoration: BoxDecoration(color: tokens.surface),
                    children: <Widget>[
                      SizedBox(
                        height: _headerHeight,
                        child: const Padding(
                          padding: EdgeInsets.all(6),
                          child: Text('Row', style: TextStyle(fontSize: 11)),
                        ),
                      ),
                    ],
                  ),
                  for (final row in shown)
                    TableRow(
                      children: <Widget>[
                        Container(
                          key: ValueKey<String>('import-label-$row'),
                          height: _rowHeight,
                          alignment: Alignment.centerLeft,
                          padding: const EdgeInsets.symmetric(horizontal: 6),
                          child: Text(
                            '${row + 1}  ${_table.rowLabel(row)}',
                            maxLines: 3,
                            overflow: TextOverflow.ellipsis,
                            style: text.labelSmall,
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Table(
                  defaultColumnWidth: const FixedColumnWidth(_cellWidth),
                  border: TableBorder.all(color: tokens.borderSubtle),
                  children: <TableRow>[
                    TableRow(
                      decoration: BoxDecoration(color: tokens.surface),
                      children: <Widget>[
                        for (final column in columns)
                          InkWell(
                            key: ValueKey<String>('import-heading-$column'),
                            onTap: () => _pickRole(column),
                            child: Container(
                              height: _headerHeight,
                              padding: const EdgeInsets.all(6),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: <Widget>[
                                  Text(
                                    _table.headingOf(column),
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: text.labelMedium?.copyWith(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Row(
                                    children: <Widget>[
                                      Expanded(
                                        child: Text(
                                          importColumnRoleLabels[importColumnRole(
                                            _table.layout,
                                            column,
                                          )]!,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: text.bodySmall?.copyWith(
                                            color: tokens.muted,
                                          ),
                                        ),
                                      ),
                                      const Icon(
                                        Icons.arrow_drop_down,
                                        size: 18,
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ),
                      ],
                    ),
                    for (final row in shown)
                      TableRow(
                        children: <Widget>[
                          for (final column in columns)
                            InkWell(
                              key: ValueKey<String>('import-cell-$row-$column'),
                              onTap: () => _editCell(row, column),
                              child: Container(
                                height: _rowHeight,
                                alignment: Alignment.centerLeft,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                ),
                                decoration: _isBad(row, column, flagged)
                                    ? BoxDecoration(
                                        color: Colors.amber.withValues(
                                          alpha: 0.25,
                                        ),
                                        border: Border.all(
                                          color: Colors.amber.shade800,
                                          width: 2,
                                        ),
                                      )
                                    : null,
                                child: Text(
                                  _table.cell(row, column),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: text.bodySmall,
                                ),
                              ),
                            ),
                        ],
                      ),
                  ],
                ),
              ),
            ),
          ],
        ),
        ListPager(
          page: paged,
          onChanged: (value) => setState(() => _page = value),
        ),
        const SizedBox(height: 14),
        Text(
          'Check the date of every attendance column',
          style: text.titleSmall,
        ),
        const SizedBox(height: 6),
        if (_table.layout.meetingColumns.isEmpty)
          Text(
            'Set at least one column to "Attendance" above.',
            style: text.bodySmall?.copyWith(color: tokens.muted),
          ),
        for (final meeting in _table.layout.meetingColumns)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: CampusCard(
              padding: const EdgeInsets.all(10),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Text(
                    _table.headingOf(meeting.column),
                    style: text.labelLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  for (var i = 0; i < meeting.slots.length; i++)
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        OutlinedButton.icon(
                          key: ValueKey<String>(
                            'import-date-${meeting.column}-$i',
                          ),
                          onPressed: () =>
                              _pickDate(meeting.column, i, meeting.slots),
                          icon: const Icon(Icons.event, size: 16),
                          label: Text(
                            meeting.slots[i].date.isEmpty
                                ? 'Choose date'
                                : meeting.slots[i].date,
                          ),
                        ),
                        OutlinedButton(
                          onPressed: () => _pickTime(
                            meeting.column,
                            i,
                            meeting.slots,
                            start: true,
                          ),
                          child: Text(
                            meeting.slots[i].startTime.isEmpty
                                ? 'Start'
                                : meeting.slots[i].startTime,
                          ),
                        ),
                        OutlinedButton(
                          onPressed: () => _pickTime(
                            meeting.column,
                            i,
                            meeting.slots,
                            start: false,
                          ),
                          child: Text(
                            meeting.slots[i].endTime.isEmpty
                                ? 'End'
                                : meeting.slots[i].endTime,
                          ),
                        ),
                        if (meeting.slots.length > 1)
                          IconButton(
                            tooltip: 'Remove this meeting',
                            onPressed: () =>
                                _setSlots(meeting.column, <ImportSlot>[
                                  for (var j = 0; j < meeting.slots.length; j++)
                                    if (j != i) meeting.slots[j],
                                ]),
                            icon: const Icon(Icons.close, size: 18),
                          ),
                      ],
                    ),
                  if (meeting.slots.length < 6)
                    Align(
                      alignment: Alignment.centerLeft,
                      child: TextButton.icon(
                        onPressed: () => _setSlots(meeting.column, <ImportSlot>[
                          ...meeting.slots,
                          widget.draft.blankSlot(),
                        ]),
                        icon: const Icon(Icons.add, size: 14),
                        label: const Text('Another meeting (cells like P/A)'),
                      ),
                    ),
                ],
              ),
            ),
          ),
        if (widget.draft.isScan)
          CampusCard(
            borderColor: BrandColors.brandMaroon,
            padding: EdgeInsets.zero,
            child: CheckboxListTile(
              key: ValueKey<String>('import-reviewed-${_table.id}'),
              controlAffinity: ListTileControlAffinity.leading,
              value: widget.draft.reviewedTableIds.contains(_table.id),
              title: Text(
                'I compared ${_table.label} with the picture, row by row, including the cells that are not highlighted.',
              ),
              onChanged: (value) => _change(() {
                if (value ?? false) {
                  widget.draft.reviewedTableIds.add(_table.id);
                } else {
                  widget.draft.reviewedTableIds.remove(_table.id);
                }
              }),
            ),
          ),
      ],
    );
  }
}

/// An amber note the professor should read.
class ImportNotice extends StatelessWidget {
  const ImportNotice({super.key, required this.message});

  final String message;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(10),
    decoration: BoxDecoration(
      color: Colors.amber.withValues(alpha: 0.18),
      border: Border.all(color: Colors.amber.shade800),
    ),
    child: Text(message, style: Theme.of(context).textTheme.bodySmall),
  );
}

class _ZoomableImage extends StatelessWidget {
  const _ZoomableImage({required this.dataUrl});

  final String dataUrl;

  @override
  Widget build(BuildContext context) {
    final bytes = dataUrlBytes(dataUrl);
    Widget viewer() => InteractiveViewer(
      maxScale: 8,
      child: Center(child: Image.memory(bytes, gaplessPlayback: true)),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Container(
          height: 260,
          decoration: BoxDecoration(
            border: Border.all(color: BrandTheme.of(context).borderSubtle),
          ),
          child: ClipRect(child: viewer()),
        ),
        TextButton.icon(
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => Scaffold(
                backgroundColor: Colors.black,
                appBar: const CampusHeader(title: 'Compare'),
                body: viewer(),
              ),
            ),
          ),
          icon: const Icon(Icons.fullscreen, size: 18),
          label: const Text('Open full screen (pinch to zoom)'),
        ),
      ],
    );
  }
}

class _CellDialog extends StatefulWidget {
  const _CellDialog({
    required this.title,
    required this.initial,
    this.readings,
  });

  final String title;
  final String initial;
  final List<String>? readings;

  @override
  State<_CellDialog> createState() => _CellDialogState();
}

class _CellDialogState extends State<_CellDialog> {
  late final TextEditingController _value = TextEditingController(
    text: widget.initial == attendanceImportUnclear ? '' : widget.initial,
  );

  @override
  void dispose() {
    _value.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final readings = widget.readings;
    return AlertDialog(
      shape: const RoundedRectangleBorder(),
      title: Text(widget.title),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          if (readings != null && readings.length == 2)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                'Read as "${readings[0].isEmpty ? 'blank' : readings[0]}" and '
                '"${readings[1].isEmpty ? 'blank' : readings[1]}". Check the picture.',
              ),
            ),
          TextField(
            key: const ValueKey<String>('import-cell-input'),
            controller: _value,
            autofocus: true,
            maxLength: AttendanceImportLimits.cellChars,
            decoration: const InputDecoration(
              labelText: 'What the sheet shows',
              helperText: 'Leave empty to skip this cell.',
            ),
            onSubmitted: (value) => Navigator.of(context).pop(value),
          ),
        ],
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(_value.text),
          child: const Text('Save'),
        ),
      ],
    );
  }
}
