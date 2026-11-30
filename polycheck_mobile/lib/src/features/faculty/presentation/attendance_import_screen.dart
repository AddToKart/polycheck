import 'dart:async';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/attendance_import.dart';
import '../../../core/polycheck_core.dart';
import '../../../core/utils/attendance_import_notice.dart';
import '../data/attendance_import_draft.dart';
import '../data/attendance_import_pickers.dart';
import '../data/import_page_image.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/import_page_editor.dart';
import 'widgets/import_review_panel.dart';
import 'widgets/import_table_check.dart';

enum _Step { file, pages, check, review, done }

const Map<_Step, String> _stepLabels = <_Step, String>{
  _Step.file: 'File',
  _Step.pages: 'Read pages',
  _Step.check: 'Check the sheet',
  _Step.review: 'Review and save',
};

const Duration _previewDelay = Duration(milliseconds: 400);

/// A photo or scanned page waiting to be prepared and read. It stays on this
/// phone until the professor sends the prepared picture.
class _Page {
  _Page(this.number, this.source);

  final int number;
  final ImportPageSource source;
  ImportPageEdits edits = const ImportPageEdits();

  /// Exactly what would be sent with the current edits.
  Uint8List? prepared;
  bool read = false;
}

String _marksSaved(int created, int changed, int classes) =>
    '$created new, $changed changed, $classes past classes created';

/// Importing the professor's own attendance sheet: file or photos, check,
/// review, save, with history and undo. Mirrors the web page.
class AttendanceImportScreen extends ConsumerStatefulWidget {
  const AttendanceImportScreen({super.key, required this.sectionId});

  final String sectionId;

  @override
  ConsumerState<AttendanceImportScreen> createState() =>
      _AttendanceImportScreenState();
}

class _AttendanceImportScreenState
    extends ConsumerState<AttendanceImportScreen> {
  ImportCapabilities? _capabilities;
  List<ImportHistoryEntry> _history = const <ImportHistoryEntry>[];
  String? _loadError;

  _Step _step = _Step.file;
  ImportDraft? _draft;
  final List<_Page> _pages = <_Page>[];
  String? _activeTable;
  String? _busy;
  String? _error;
  bool _consent = false;
  DateTime? _weekOne;
  ImportPreview? _preview;
  bool _checking = false;
  String? _reviewError;
  String? _saved;
  Timer? _previewTimer;
  int _previewRequest = 0;
  final ScrollController _scroll = ScrollController();

  AttendanceImportApi get _api => ref.read(attendanceImportApiProvider);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _previewTimer?.cancel();
    _scroll.dispose();
    super.dispose();
  }

  String _message(Object error) => switch (error) {
    ApiRequestError() => error.message,
    ImportPageException() => error.message,
    _ => 'Something went wrong. Please try again.',
  };

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final capabilities = await _api.capabilities(widget.sectionId);
      final history = await _api.history(widget.sectionId);
      if (!mounted) return;
      setState(() {
        _capabilities = capabilities;
        _history = history;
      });
    } catch (error) {
      if (mounted) setState(() => _loadError = _message(error));
    }
  }

  Future<void> _work(String label, Future<void> Function() task) async {
    if (_busy != null) return;
    setState(() {
      _busy = label;
      _error = null;
    });
    try {
      await task();
    } catch (error) {
      if (mounted) setState(() => _error = _message(error));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  void _go(_Step step) {
    setState(() => _step = step);
    if (_scroll.hasClients) _scroll.jumpTo(0);
    if (step == _Step.review) _schedulePreview();
  }

  void _reset() {
    _previewTimer?.cancel();
    _previewRequest++;
    setState(() {
      _draft = null;
      _pages.clear();
      _preview = null;
      _error = null;
      _reviewError = null;
      _weekOne = null;
      _saved = null;
      _consent = false;
      _step = _Step.file;
    });
  }

  /// The review follows every choice the professor makes. Until the new one
  /// arrives, the shown one cannot be saved.
  void _schedulePreview() {
    _previewTimer?.cancel();
    final request = ++_previewRequest;
    setState(() => _checking = true);
    _previewTimer = Timer(_previewDelay, () async {
      final draft = _draft;
      if (draft == null) return;
      try {
        final preview = await _api.preview(widget.sectionId, draft.buildPlan());
        if (!mounted || request != _previewRequest) return;
        setState(() {
          _preview = preview;
          _checking = false;
        });
      } catch (error) {
        if (!mounted || request != _previewRequest) return;
        setState(() {
          _preview = null;
          _checking = false;
          _reviewError = _message(error);
        });
      }
    });
  }

  void _draftChanged() {
    setState(() => _reviewError = null);
    if (_step == _Step.review) _schedulePreview();
  }

  // ── Step 1: file or photos ──

  Future<void> _chooseFile() => _work('file', () async {
    final picked = await ref
        .read(attendanceImportPickersProvider)
        .pickSheetFile();
    if (picked == null) return;
    final result = await _api.readFile(
      widget.sectionId,
      picked.bytes,
      picked.name,
    );
    final draft = ImportDraft.fromFile(result);
    final pages = <_Page>[];
    if (result.source == 'pdf_text' || result.source == 'scan') {
      for (final page in result.pages) {
        pages.add(
          _Page(
            page.page,
            await prepareImportSource(dataUrlBytes(page.dataUrl)),
          ),
        );
      }
    }
    var step = _Step.pages;
    if (draft.tables.isNotEmpty) {
      draft.applyAnalysis(
        await _api.analyze(
          widget.sectionId,
          draft.analyzeInput(keepLayouts: false),
        ),
      );
      step = _Step.check;
    }
    if (!mounted) return;
    setState(() {
      _draft = draft;
      _pages
        ..clear()
        ..addAll(pages);
      _activeTable = draft.tables.isEmpty ? null : draft.tables.first.id;
    });
    for (final warning in result.warnings) {
      CampusToast.showIn(
        context,
        warning,
        tone: CampusToastTone.warning,
        duration: const Duration(seconds: 6),
      );
    }
    for (final page in _pages) {
      await _prepare(page);
    }
    _go(step);
  });

  Future<void> _prepare(_Page page) async {
    final prepared = await renderImportPage(page.source, page.edits);
    if (mounted) setState(() => page.prepared = prepared);
  }

  Future<void> _addPhotos({required bool camera}) => _work('photos', () async {
    final pickers = ref.read(attendanceImportPickersProvider);
    final photos = camera
        ? await pickers.takePhoto()
        : await pickers.choosePhotos();
    if (photos.isEmpty) return;
    if (_pages.length + photos.length > AttendanceImportLimits.aiPages) {
      throw const ImportPageException(
        'One import can have at most ${AttendanceImportLimits.aiPages} pages.',
      );
    }
    var number = _pages.fold(0, (max, p) => p.number > max ? p.number : max);
    for (final photo in photos) {
      final page = _Page(++number, await prepareImportSource(photo.bytes));
      await _prepare(page);
      if (!mounted) return;
      setState(() => _pages.add(page));
    }
    _draft ??= ImportDraft(fileName: photos.first.name, source: 'scan');
    _go(_Step.pages);
  });

  // ── Step 2: read pages ──

  Future<void> _editPage(_Page page) async {
    final edits = await Navigator.of(context).push<ImportPageEdits>(
      MaterialPageRoute<ImportPageEdits>(
        builder: (_) =>
            ImportPageEditorScreen(source: page.source, initial: page.edits),
      ),
    );
    if (edits == null || !mounted) return;
    setState(() {
      page.edits = edits;
      // Nothing can be sent until the new picture exists.
      page.prepared = null;
    });
    await _work('prepare', () => _prepare(page));
  }

  Future<void> _readPage(_Page page) => _work('page-${page.number}', () async {
    final image = jpegDataUrl(page.prepared!);
    final reading = await _api.readPage(
      widget.sectionId,
      imageDataUrl: image,
      pageNumber: page.number,
      // The version of the text shown here, so nobody agrees to wording they
      // have not seen.
      noticeVersion: aiSheetNoticeVersion,
    );
    if (!mounted) return;
    setState(() {
      page.read = true;
      _draft?.addReading(reading, image);
      _capabilities = ImportCapabilities(
        aiReading: _capabilities!.aiReading.withUsed(reading.pagesUsedToday),
        noticeVersion: _capabilities!.noticeVersion,
      );
    });
  });

  void _removePage(_Page page) => setState(() {
    _pages.remove(page);
    if (_draft?.isScan ?? false) _draft!.removeTable('page-${page.number}');
  });

  Future<void> _toCheck() => _work('analyze', () async {
    final draft = _draft!;
    // Pages read since the last visit get first guesses; tables already set up
    // keep theirs.
    final fresh = draft.included
        .where((table) => table.layout.meetingColumns.isEmpty)
        .toList();
    if (fresh.isNotEmpty) {
      final weekFlag = draft.needsWeekOne;
      final analysis = await _api.analyze(widget.sectionId, <String, dynamic>{
        'tables': fresh.map((table) => table.raw.toJson()).toList(),
        'headerRows': <String, int>{
          for (final table in fresh)
            if (table.layout.headerRow >= 0) table.id: table.layout.headerRow,
        },
      });
      draft.applyAnalysis(analysis);
      draft.needsWeekOne = weekFlag || analysis.needsWeekOne;
    }
    if (draft.table(_activeTable) == null) {
      _activeTable = draft.tables.isEmpty ? null : draft.tables.first.id;
    }
    _go(_Step.check);
  });

  // ── Step 3: check ──

  Future<void> _changeHeaderRow(ImportDraftTable table, int row) =>
      _work('analyze', () async {
        final analysis = await _api.analyze(widget.sectionId, <String, dynamic>{
          'tables': <Map<String, dynamic>>[table.raw.toJson()],
          'headerRows': <String, int>{table.id: row},
        });
        final layout = analysis.layouts[table.id];
        if (layout == null || !mounted) return;
        setState(() => table.layout = layout);
        _draftChanged();
      });

  Future<void> _fillWeeks() async {
    final today = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      helpText: 'WHEN DID WEEK 1 START?',
      initialDate: _weekOne ?? today,
      firstDate: DateTime(today.year - 1, today.month),
      lastDate: today,
    );
    if (picked == null || !mounted) return;
    _weekOne = picked;
    await _work('analyze', () async {
      final draft = _draft!;
      final iso =
          '${picked.year}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}';
      draft.applyAnalysis(
        await _api.analyze(
          widget.sectionId,
          draft.analyzeInput(keepLayouts: false, weekOneDate: iso),
        ),
      );
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Dates filled in. Check every date against your sheet.',
      );
      _draftChanged();
    });
  }

  Future<void> _toReview() => _work('analyze', () async {
    final draft = _draft!;
    // The symbols must come from the columns the professor actually chose.
    final weekFlag = draft.needsWeekOne;
    draft.applyAnalysis(
      await _api.analyze(
        widget.sectionId,
        draft.analyzeInput(keepLayouts: true),
      ),
    );
    draft.needsWeekOne = weekFlag;
    _preview = null;
    _reviewError = null;
    _go(_Step.review);
  });

  // ── Step 4: save, history, undo ──

  Future<void> _save() => _work('save', () async {
    final preview = _preview;
    if (preview == null || !preview.canSave) return;
    try {
      final result = await _api.save(
        widget.sectionId,
        _draft!.buildPlan(),
        preview.checksum,
      );
      final history = await _api.history(widget.sectionId);
      if (!mounted) return;
      setState(() {
        _history = history;
        _saved = _marksSaved(
          result.createdRecords,
          result.updatedRecords,
          result.createdSessions,
        );
      });
      _go(_Step.done);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _preview = null;
        _reviewError = _message(error);
      });
      _schedulePreview();
    }
  });

  Future<void> _undo(ImportHistoryEntry entry) async {
    final confirmed = await showFacultyConfirm(
      context,
      title: 'Undo this import?',
      message:
          '${entry.fileName}\n\nMarks it added are removed and marks it changed go back. Anything changed after the import, including a student\'s excuse or dispute, is kept. Empty classes it created are removed.',
      confirmLabel: 'Undo import',
      destructive: true,
    );
    if (!confirmed || !mounted) return;
    await _work('undo', () async {
      final result = await _api.undo(widget.sectionId, entry.id);
      final history = await _api.history(widget.sectionId);
      if (!mounted) return;
      setState(() => _history = history);
      CampusToast.showIn(
        context,
        '${result.removedRecords} removed, ${result.restoredRecords} restored, ${result.removedSessions} classes removed.'
        '${result.keptRecords > 0 ? ' ${result.keptRecords} changed since the import were kept.' : ''}',
        tone: result.keptRecords > 0
            ? CampusToastTone.warning
            : CampusToastTone.success,
        duration: const Duration(seconds: 6),
      );
      if (_step == _Step.done) _reset();
    });
  }

  bool get _unsaved => _draft != null && _step != _Step.done;

  Future<void> _confirmLeave() async {
    final leave = await showFacultyConfirm(
      context,
      title: 'Leave the import?',
      message: 'Nothing has been saved, and your checking will be lost.',
      confirmLabel: 'Leave',
      destructive: true,
    );
    if (leave && mounted) Navigator.of(context).pop();
  }

  // ── Layout ──

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_unsaved && _busy != 'save',
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop && _busy != 'save') _confirmLeave();
      },
      child: FacultyScaffold(
        title: 'Import attendance',
        showDefaultActions: false,
        body: _loadError != null
            ? FacultyError(message: _loadError!, onRetry: _load)
            : _capabilities == null
            ? const FacultyLoading(label: 'Loading.')
            : SingleChildScrollView(
                controller: _scroll,
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    if (_step != _Step.done) _stepList(),
                    if (_error != null && _step != _Step.review)
                      _errorText(_error!),
                    if (_busy != null && _busy != 'save') _progress(),
                    ...switch (_step) {
                      _Step.file => _fileStep(),
                      _Step.pages => _pagesStep(),
                      _Step.check => _checkStep(),
                      _Step.review => _reviewStep(),
                      _Step.done => _doneStep(),
                    },
                  ],
                ),
              ),
      ),
    );
  }

  Widget _stepList() {
    final steps = _stepLabels.entries
        .where((e) => e.key != _Step.pages || _pages.isNotEmpty)
        .toList();
    final text = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Wrap(
        spacing: 12,
        runSpacing: 4,
        children: <Widget>[
          for (var i = 0; i < steps.length; i++)
            Text(
              '${i + 1}. ${steps[i].value}',
              style: text.labelMedium?.copyWith(
                fontWeight: steps[i].key == _step
                    ? FontWeight.w800
                    : FontWeight.w400,
                color: steps[i].key == _step
                    ? null
                    : BrandTheme.of(context).muted,
              ),
            ),
        ],
      ),
    );
  }

  Widget _errorText(String message) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: Semantics(
      liveRegion: true,
      child: Text(
        message,
        style: TextStyle(color: Theme.of(context).colorScheme.error),
      ),
    ),
  );

  Widget _progress() => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: Row(
      children: <Widget>[
        const SizedBox(
          width: 16,
          height: 16,
          child: CircularProgressIndicator(strokeWidth: 2),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Text(
            _busy!.startsWith('page-')
                ? 'Reading the page twice and comparing. This can take a minute.'
                : 'Working…',
          ),
        ),
      ],
    ),
  );

  List<Widget> _fileStep() {
    final text = Theme.of(context).textTheme;
    final ai = _capabilities!.aiReading;
    final idle = _busy == null;
    return <Widget>[
      CampusCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text('Excel, CSV or PDF', style: text.titleSmall),
            const SizedBox(height: 4),
            Text(
              'Up to 8 MB. Excel is the most accurate. A PDF made on a computer is read as text; a scanned PDF needs AI reading.',
              style: text.bodySmall,
            ),
            const SizedBox(height: 10),
            CampusButton(
              key: const ValueKey<String>('import-choose-file'),
              label: 'Choose file',
              icon: Icons.upload_file,
              onPressed: idle ? _chooseFile : null,
            ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      CampusCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text('Photos of a sheet', style: text.titleSmall),
            const SizedBox(height: 4),
            Text(
              ai.enabled
                  ? 'Take each page flat, in good light, with the whole table visible. You can cover and crop before anything is sent.'
                  : ai.reason ?? 'AI reading is not available.',
              style: text.bodySmall,
            ),
            if (ai.enabled) ...<Widget>[
              const SizedBox(height: 10),
              CampusButton(
                label: 'Take a photo',
                icon: Icons.photo_camera_outlined,
                variant: CampusButtonVariant.outline,
                onPressed: idle ? () => _addPhotos(camera: true) : null,
              ),
              const SizedBox(height: 8),
              CampusButton(
                label: 'Choose photos',
                icon: Icons.photo_library_outlined,
                variant: CampusButtonVariant.outline,
                onPressed: idle ? () => _addPhotos(camera: false) : null,
              ),
            ],
          ],
        ),
      ),
      const SizedBox(height: 8),
      Text(
        'Nothing is recorded until you review it and press Save. PolyCheck does not keep your file.',
        style: text.bodySmall?.copyWith(color: BrandTheme.of(context).muted),
      ),
      const SizedBox(height: 18),
      Text('Earlier imports', style: text.titleSmall),
      if (_history.isEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Text('None yet.', style: text.bodySmall),
        ),
      for (final entry in _history) _historyTile(entry),
    ];
  }

  Widget _historyTile(ImportHistoryEntry entry) {
    final when = DateTime.tryParse(entry.createdAt)?.toUtc().add(
      // Campus time, whatever the phone's zone.
      const Duration(hours: 8),
    );
    final stamp = when == null
        ? ''
        : '${when.year}-${when.month.toString().padLeft(2, '0')}-${when.day.toString().padLeft(2, '0')} '
              '${when.hour.toString().padLeft(2, '0')}:${when.minute.toString().padLeft(2, '0')}';
    return Padding(
      padding: const EdgeInsets.only(top: 8),
      child: CampusCard(
        padding: const EdgeInsets.all(10),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    entry.fileName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelLarge,
                  ),
                  Text(
                    '$stamp · ${entry.createdByName}'
                    '${entry.aiModel == null ? '' : ' · read by AI (${entry.aiModel})'}\n'
                    '${_marksSaved(entry.createdRecords, entry.updatedRecords, entry.createdSessions)}',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            if (entry.undoneAt != null)
              const Text('Undone')
            else
              TextButton(
                key: ValueKey<String>('import-undo-${entry.id}'),
                onPressed: _busy == null ? () => _undo(entry) : null,
                child: const Text('Undo'),
              ),
          ],
        ),
      ),
    );
  }

  List<Widget> _pagesStep() {
    final text = Theme.of(context).textTheme;
    final ai = _capabilities!.aiReading;
    final blocked = !ai.enabled
        ? ai.reason
        : !_consent
        ? 'Tick the box above first.'
        : ai.pagesUsedToday >= ai.pagesPerDay
        ? 'Today\'s limit of ${ai.pagesPerDay} pages is used up.'
        : null;
    return <Widget>[
      CampusCard(
        borderColor: BrandColors.brandMaroon,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Before a page is sent for AI reading',
              style: text.titleSmall,
            ),
            for (final point in aiSheetNoticePoints)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text('• $point', style: text.bodySmall),
              ),
            if (ai.enabled) ...<Widget>[
              const SizedBox(height: 8),
              Text(
                'Pages go to ${ai.provider} (model ${ai.model}). Used today: ${ai.pagesUsedToday} of ${ai.pagesPerDay}.',
                style: text.bodySmall?.copyWith(fontWeight: FontWeight.w700),
              ),
              CheckboxListTile(
                key: const ValueKey<String>('import-consent'),
                contentPadding: EdgeInsets.zero,
                controlAffinity: ListTileControlAffinity.leading,
                value: _consent,
                title: Text(aiSheetNoticeConfirmation, style: text.bodyMedium),
                onChanged: (value) => setState(() => _consent = value ?? false),
              ),
            ],
          ],
        ),
      ),
      for (final page in _pages)
        Padding(
          padding: const EdgeInsets.only(top: 12),
          child: CampusCard(
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        'Page ${page.number}${page.read ? ' · read' : ''}',
                        style: text.titleSmall,
                      ),
                    ),
                    IconButton(
                      tooltip: 'Remove page ${page.number}',
                      onPressed: _busy == null ? () => _removePage(page) : null,
                      icon: const Icon(Icons.delete_outline),
                    ),
                  ],
                ),
                Text(
                  'This is exactly what will be sent:',
                  style: text.bodySmall,
                ),
                const SizedBox(height: 4),
                SizedBox(
                  height: 220,
                  child: page.prepared == null
                      ? const Center(child: CircularProgressIndicator())
                      : InteractiveViewer(
                          maxScale: 8,
                          child: Image.memory(
                            page.prepared!,
                            gaplessPlayback: true,
                          ),
                        ),
                ),
                const SizedBox(height: 8),
                CampusButton(
                  label: 'Cover, crop or turn',
                  icon: Icons.crop,
                  variant: CampusButtonVariant.outline,
                  onPressed: _busy == null ? () => _editPage(page) : null,
                ),
                const SizedBox(height: 8),
                CampusButton(
                  key: ValueKey<String>('import-read-${page.number}'),
                  label: page.read
                      ? 'Read this page again'
                      : 'Read this page with AI',
                  icon: Icons.auto_awesome_outlined,
                  loading: _busy == 'page-${page.number}',
                  onPressed:
                      blocked == null && _busy == null && page.prepared != null
                      ? () => _readPage(page)
                      : null,
                ),
                if (blocked != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Text(blocked, style: text.bodySmall),
                  ),
              ],
            ),
          ),
        ),
      const SizedBox(height: 12),
      if (ai.enabled && _pages.length < AttendanceImportLimits.aiPages)
        Wrap(
          spacing: 8,
          children: <Widget>[
            OutlinedButton.icon(
              onPressed: _busy == null ? () => _addPhotos(camera: true) : null,
              icon: const Icon(Icons.add_a_photo_outlined, size: 16),
              label: const Text('Take another'),
            ),
            OutlinedButton.icon(
              onPressed: _busy == null ? () => _addPhotos(camera: false) : null,
              icon: const Icon(Icons.photo_library_outlined, size: 16),
              label: const Text('Add photos'),
            ),
          ],
        ),
      const SizedBox(height: 12),
      CampusButton(
        label: 'Next: check the sheet',
        onPressed: _busy == null && (_draft?.included.isNotEmpty ?? false)
            ? _toCheck
            : null,
      ),
      TextButton(
        onPressed: _busy == null ? _reset : null,
        child: const Text('Start over'),
      ),
    ];
  }

  List<Widget> _checkStep() {
    final draft = _draft!;
    final table =
        draft.table(_activeTable) ??
        (draft.tables.isEmpty ? null : draft.tables.first);
    if (table == null) return <Widget>[const SizedBox.shrink()];
    return <Widget>[
      if (draft.tables.length > 1) ...<Widget>[
        Wrap(
          spacing: 8,
          children: <Widget>[
            for (final entry in draft.tables)
              ChoiceChip(
                label: Text(
                  '${entry.label}'
                  '${draft.isScan && draft.reviewedTableIds.contains(entry.id) ? ' ✓' : ''}'
                  '${entry.include ? '' : ' (left out)'}',
                ),
                selected: entry.id == table.id,
                onSelected: (_) => setState(() => _activeTable = entry.id),
              ),
          ],
        ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: Text('Import ${table.label}'),
          value: table.include,
          onChanged: (value) {
            table.include = value;
            _draftChanged();
          },
        ),
      ],
      if (draft.needsWeekOne)
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: CampusCard(
            padding: const EdgeInsets.all(10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                const Text(
                  'Your sheet uses week numbers. Choose when week 1 started. This resets the column choices to the suggestions, then dates them.',
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  onPressed: _busy == null ? _fillWeeks : null,
                  icon: const Icon(Icons.event, size: 16),
                  label: const Text('Choose week 1 date'),
                ),
              ],
            ),
          ),
        ),
      if (table.include)
        ImportTableCheck(
          key: ValueKey<String>('import-table-${table.id}'),
          draft: draft,
          table: table,
          problems: <ImportProblem>[
            for (final problem in _preview?.problems ?? const <ImportProblem>[])
              if (problem.tableId == table.id) problem,
          ],
          onChanged: _draftChanged,
          onHeaderRow: (row) => _changeHeaderRow(table, row),
        )
      else
        Text('${table.label} is left out of this import.'),
      const SizedBox(height: 16),
      CampusButton(
        key: const ValueKey<String>('import-to-review'),
        label: 'Next: review',
        onPressed: _busy == null && draft.included.isNotEmpty
            ? _toReview
            : null,
      ),
      if (_pages.isNotEmpty)
        TextButton(
          onPressed: _busy == null ? () => _go(_Step.pages) : null,
          child: const Text('Back to pages'),
        ),
      TextButton(
        onPressed: _busy == null ? _reset : null,
        child: const Text('Start over'),
      ),
    ];
  }

  List<Widget> _reviewStep() => <Widget>[
    Align(
      alignment: Alignment.centerLeft,
      child: TextButton.icon(
        onPressed: _busy == null ? () => _go(_Step.check) : null,
        icon: const Icon(Icons.arrow_back, size: 16),
        label: const Text('Back to the sheet'),
      ),
    ),
    ImportReviewPanel(
      draft: _draft!,
      preview: _preview,
      checking: _checking,
      saving: _busy == 'save',
      error: _reviewError ?? _error,
      onChanged: _draftChanged,
      onFix: (problem) {
        if (problem.tableId != null) _activeTable = problem.tableId;
        _go(_Step.check);
      },
      onSave: _save,
    ),
  ];

  List<Widget> _doneStep() => <Widget>[
    CampusCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            'Attendance saved',
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 6),
          Text('$_saved. These marks are labelled "Imported by professor".'),
          const SizedBox(height: 14),
          CampusButton(
            label: 'Back to the section',
            onPressed: () => Navigator.of(context).maybePop(),
          ),
          const SizedBox(height: 8),
          CampusButton(
            label: 'Import another file',
            variant: CampusButtonVariant.outline,
            onPressed: _reset,
          ),
          if (_history.isNotEmpty && _history.first.undoneAt == null)
            TextButton(
              onPressed: _busy == null ? () => _undo(_history.first) : null,
              child: const Text('Undo this import'),
            ),
        ],
      ),
    ),
  ];
}
