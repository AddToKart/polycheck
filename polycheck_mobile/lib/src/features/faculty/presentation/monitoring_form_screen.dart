import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/polycheck_core.dart';
import 'widgets/class_monitoring_form.dart';
import 'widgets/cockpit_proofs_section.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/month_class_card.dart';

/// A section's monthly Faculty Attendance Monitoring Form: one row for every
/// class held, each with its Class Monitoring Form. Mirrors the web page at
/// `/faculty/sections/[id]/monitoring-form`. Separate from the 7-day, 30-day
/// and semester reports.
class MonitoringFormScreen extends ConsumerStatefulWidget {
  const MonitoringFormScreen({super.key, required this.sectionId});

  final String sectionId;

  @override
  ConsumerState<MonitoringFormScreen> createState() =>
      _MonitoringFormScreenState();
}

class _MonitoringFormScreenState extends ConsumerState<MonitoringFormScreen> {
  final TextEditingController _name = TextEditingController();
  MonitoringFormPreview? _preview;
  String? _loadError;
  String _submitted = formatCampusDate();
  bool _attachSheets = true;
  bool _loading = true;
  bool _saving = false;
  bool _downloading = false;

  /// A slower answer for a month chosen earlier must not replace a newer one.
  int _request = 0;

  /// Typed but unsaved text survives reloading after one class is edited.
  bool _filled = false;

  /// Each class's meeting as shown on its card, by session.
  final Map<String, MeetingDraft> _drafts = <String, MeetingDraft>{};
  bool _savingMeetings = false;
  bool _downloadingCsv = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final draft in _drafts.values) {
      draft.dispose();
    }
    _name.dispose();
    super.dispose();
  }

  /// Keeps what was typed on other cards; classes in [saved] start over from
  /// what the server now holds.
  void _syncDrafts(MonitoringFormPreview preview, Set<String> saved) {
    final shown = <String>{for (final item in preview.classes) item.sessionId};
    final gone = _drafts.keys.where((id) => !shown.contains(id)).toList();
    final dropped = <MeetingDraft>[for (final id in gone) _drafts.remove(id)!];
    if (dropped.isNotEmpty) {
      // Their fields are still on screen until the next frame.
      WidgetsBinding.instance.addPostFrameCallback((_) {
        for (final draft in dropped) {
          draft.dispose();
        }
      });
    }
    for (final item in preview.classes) {
      final draft = _drafts[item.sessionId];
      if (draft == null) {
        _drafts[item.sessionId] = MeetingDraft(item);
        continue;
      }
      final keep = draft.changed && !saved.contains(item.sessionId);
      draft.item = item;
      if (!keep) draft.reset();
    }
  }

  Future<void> _load([
    String? month,
    Set<String> saved = const <String>{},
  ]) async {
    final mine = ++_request;
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final preview = await ref
          .read(monitoringFormApiProvider)
          .preview(widget.sectionId, month: month);
      if (!mounted || mine != _request) return;
      if (!_filled) {
        _filled = true;
        _name.text = preview.printedName ?? '';
      }
      setState(() {
        _syncDrafts(preview, saved);
        _preview = preview;
        _loading = false;
      });
    } on ApiRequestError catch (error) {
      if (!mounted || mine != _request) return;
      setState(() {
        _loadError = error.message;
        _loading = false;
      });
    }
  }

  bool get _changed {
    final preview = _preview;
    if (preview == null) return false;
    return _name.text.trim() != (preview.printedName ?? '');
  }

  Future<void> _saveSettings() async {
    if (!_changed) return;
    await _change(
      () => ref
          .read(monitoringFormApiProvider)
          .saveSettings(widget.sectionId, printedName: _name.text.trim()),
      'Saved.',
    );
  }

  Future<void> _removeSectionMeeting() => _change(
    () => ref
        .read(monitoringFormApiProvider)
        .removeSectionMeeting(widget.sectionId),
    'Removed.',
  );

  Future<void> _change(Future<void> Function() save, String done) async {
    if (_saving) return;
    setState(() => _saving = true);
    try {
      await save();
      if (!mounted) return;
      CampusToast.showIn(context, done, tone: CampusToastTone.success);
      _filled = false;
      await _load(_preview?.month);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _pickDate() async {
    final current = DateTime.tryParse(_submitted) ?? DateTime.now();
    final picked = await showDatePicker(
      context: context,
      helpText: 'DATE SUBMITTED',
      initialDate: current,
      firstDate: DateTime(current.year - 2),
      lastDate: DateTime(current.year + 2),
    );
    if (picked == null || !mounted) return;
    setState(() => _submitted = formatDate(picked));
  }

  Future<void> _download() async {
    final preview = _preview;
    if (preview == null || _downloading) return;
    setState(() => _downloading = true);
    try {
      final download = await ref
          .read(monitoringFormApiProvider)
          .monthlyForm(
            widget.sectionId,
            month: preview.month,
            dateSubmitted: _submitted,
            attachSheets: _attachSheets,
          );
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } finally {
      if (mounted) setState(() => _downloading = false);
    }
  }

  List<MeetingDraft> get _changedMeetings => <MeetingDraft>[
    for (final item in _preview?.classes ?? const <MonitoringClass>[])
      if (_drafts[item.sessionId]?.changed ?? false) _drafts[item.sessionId]!,
  ];

  /// Online classes with no link of their own and none printed for them.
  List<MeetingDraft> get _missingLink => <MeetingDraft>[
    for (final item in _preview?.classes ?? const <MonitoringClass>[])
      if (_drafts[item.sessionId] case final draft?)
        if (draft.online &&
            draft.link.text.trim().isEmpty &&
            item.meetingLink == null)
          draft,
  ];

  void _copyMeeting(MeetingDraft from) {
    final link = from.link.text;
    final platform = from.platform.text;
    setState(() {
      for (final draft in _missingLink) {
        if (draft != from) {
          draft.fill(online: true, link: link, platform: platform);
        }
      }
    });
  }

  void _discardMeetings() => setState(() {
    for (final draft in _drafts.values) {
      draft.reset();
    }
  });

  Future<void> _saveMeetings() async {
    final changed = _changedMeetings;
    if (_savingMeetings ||
        changed.isEmpty ||
        changed.any((draft) => draft.hasProblem)) {
      return;
    }
    setState(() => _savingMeetings = true);
    final saved = <String>{};
    try {
      // One at a time: whatever already saved stays saved if a later one is
      // refused.
      for (final draft in changed) {
        final item = draft.item;
        final switched = draft.online != item.online;
        final link = draft.link.text.trim();
        final platform = draft.platform.text.trim();
        await ref
            .read(monitoringFormApiProvider)
            .saveClassDetails(
              item.sessionId,
              heldOnline: !item.alwaysOnline && switched ? draft.online : null,
              meetingLink: draft.online ? link : null,
              onlinePlatform: draft.online
                  ? (platform.isEmpty ? platformFromLink(link) ?? '' : platform)
                  : null,
            );
        saved.add(item.sessionId);
      }
      if (mounted) {
        CampusToast.showIn(
          context,
          '${saved.length} class${saved.length == 1 ? '' : 'es'} saved.',
          tone: CampusToastTone.success,
        );
      }
    } on ApiRequestError catch (error) {
      if (mounted) {
        CampusToast.showIn(
          context,
          saved.isEmpty
              ? error.message
              : 'Saved ${saved.length}, then: ${error.message}',
          tone: CampusToastTone.error,
        );
      }
    } finally {
      if (mounted) {
        setState(() => _savingMeetings = false);
        if (saved.isNotEmpty) await _load(_preview?.month, saved);
      }
    }
  }

  Future<void> _openProof(MonitoringClass item) async {
    var changed = false;
    await showCampusBottomSheet<void>(
      context,
      title: _classLabel(item),
      maxHeight: MediaQuery.sizeOf(context).height * 0.8,
      child: CockpitProofsSection(
        sessionId: item.sessionId,
        sectionId: widget.sectionId,
        date: item.date,
        online: _drafts[item.sessionId]?.online ?? item.online,
        canAdd: _preview?.canEdit ?? false,
        onChanged: () => changed = true,
      ),
    );
    if (changed && mounted) await _load(_preview?.month);
  }

  Future<void> _downloadCsv() async {
    final preview = _preview;
    if (preview == null || _downloadingCsv) return;
    setState(() => _downloadingCsv = true);
    try {
      final download = await ref
          .read(monitoringFormApiProvider)
          .monthlyCsv(widget.sectionId, month: preview.month);
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } finally {
      if (mounted) setState(() => _downloadingCsv = false);
    }
  }

  /// Leaving would lose what was typed, so it asks first.
  Future<void> _confirmLeave() async {
    final leave = await showFacultyConfirm(
      context,
      title: 'Leave without saving?',
      message: 'The meeting links you typed are not saved yet.',
      confirmLabel: 'Leave',
      destructive: true,
    );
    if (!leave || !mounted) return;
    _discardMeetings();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) Navigator.of(context).maybePop();
    });
  }

  Future<void> _editClass(MonitoringClass item) async {
    final saved = await showClassDetailsSheet(
      context,
      sessionId: item.sessionId,
      label: _classLabel(item),
    );
    if (!saved || !mounted) return;
    CampusToast.showIn(
      context,
      'Class details saved.',
      tone: CampusToastTone.success,
    );
    await _load(_preview?.month, <String>{item.sessionId});
  }

  static String _classLabel(MonitoringClass item) =>
      '${formatDisplayDate(item.date)} · ${formatTimeRange(item.startTime, item.endTime)}';

  @override
  Widget build(BuildContext context) {
    final preview = _preview;
    final changed = _changedMeetings;
    return PopScope(
      canPop: changed.isEmpty,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _confirmLeave();
      },
      child: FacultyScaffold(
        title: 'Monitoring form',
        subtitle: preview == null
            ? null
            : '${preview.subjectCode} · ${preview.courseSection}',
        showDefaultActions: false,
        body: _loadError != null
            ? FacultyError(
                message: _loadError!,
                onRetry: () => _load(preview?.month),
              )
            : preview == null
            ? const FacultyLoading()
            : Column(
                children: <Widget>[
                  Expanded(
                    child: FacultyPageBody(child: _content(context, preview)),
                  ),
                  if (changed.isNotEmpty) _saveBar(context, changed),
                ],
              ),
      ),
    );
  }

  Widget _saveBar(BuildContext context, List<MeetingDraft> changed) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final problem = changed.any((draft) => draft.hasProblem);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: tokens.surface,
        border: Border(top: BorderSide(color: tokens.gold, width: 3)),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Text(
                '${changed.length} class${changed.length == 1 ? '' : 'es'} '
                'with unsaved changes'
                '${problem ? '. Fix the highlighted link first.' : ''}',
                style: text.bodySmall?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              Row(
                children: <Widget>[
                  TextButton(
                    key: const ValueKey<String>('monitoring-discard'),
                    onPressed: _savingMeetings ? null : _discardMeetings,
                    child: const Text('Discard'),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: CampusButton(
                      key: const ValueKey<String>('monitoring-save-meetings'),
                      label: 'Save meetings',
                      loading: _savingMeetings,
                      onPressed: problem || _savingMeetings
                          ? null
                          : _saveMeetings,
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _monthFigures(BuildContext context, MonitoringFormPreview preview) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final online = preview.classes
        .where((item) => _drafts[item.sessionId]?.online ?? item.online)
        .length;
    final withProof = preview.classes
        .where((item) => item.photoCount > 0)
        .length;
    final figures = <(String, String)>[
      ('Face to face', '${preview.classes.length - online}'),
      ('Online', '$online'),
      ('Online without a link', '${_missingLink.length}'),
      ('With photos or proof', '$withProof of ${preview.classes.length}'),
    ];
    return LayoutBuilder(
      builder: (context, constraints) => Wrap(
        spacing: 8,
        runSpacing: 8,
        children: <Widget>[
          for (final (label, value) in figures)
            Container(
              width: (constraints.maxWidth - 8) / 2,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: tokens.surface,
                border: Border.all(color: tokens.borderSubtle),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    label,
                    style: text.bodySmall?.copyWith(color: tokens.muted),
                  ),
                  Text(
                    value,
                    key: ValueKey<String>('monitoring-figure-$label'),
                    style: text.titleLarge?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _content(BuildContext context, MonitoringFormPreview preview) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final small = text.bodySmall?.copyWith(color: tokens.muted);
    final warning = text.bodySmall?.copyWith(
      color: tokens.isDark ? tokens.gold : tokens.maroon,
      fontWeight: FontWeight.w600,
    );
    final attention = preview.classes
        .where((item) => item.warnings.isNotEmpty)
        .length;
    // Saved by older versions for the whole section; online classes without
    // their own meeting still use it.
    final savedMeeting = <String>[
      ?preview.onlinePlatform,
      ?preview.meetingLink,
    ].join(' · ');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          'The Faculty Attendance Monitoring Form for one month: one row for '
          'every class you held, each with its Class Monitoring Form. It is '
          'separate from the 7-day, 30-day and semester reports.',
          style: small,
        ),
        const SizedBox(height: 12),
        CampusCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              FacultyDropdown<String>(
                key: ValueKey<String>('monitoring-month-${preview.month}'),
                label: 'Month',
                value: preview.month,
                enabled: _changedMeetings.isEmpty,
                items: <DropdownMenuItem<String>>[
                  for (final month in preview.monthChoices)
                    DropdownMenuItem<String>(
                      value: month,
                      child: Text(monitoringMonthLabel(month)),
                    ),
                ],
                onChanged: (month) {
                  if (month != null && month != preview.month) _load(month);
                },
              ),
              if (_changedMeetings.isNotEmpty) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  'Save or discard your changes to change month.',
                  style: small,
                ),
              ],
              const SizedBox(height: 10),
              CampusButton(
                key: const ValueKey<String>('monitoring-date'),
                label: 'Date submitted: $_submitted',
                icon: Icons.event_outlined,
                variant: CampusButtonVariant.outline,
                onPressed: _pickDate,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        CampusCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              if (preview.canEdit) ...<Widget>[
                CampusTextField(
                  key: const ValueKey<String>('monitoring-name'),
                  controller: _name,
                  label: 'Your name as printed',
                  hint: 'Prof. Juan A. Dela Cruz, CPA',
                  helperText: 'Used on all your sections.',
                  textCapitalization: TextCapitalization.words,
                  maxLength: MonitoringFormLimits.facultyName,
                  onChanged: (_) => setState(() {}),
                ),
                const SizedBox(height: 10),
                CampusButton(
                  key: const ValueKey<String>('monitoring-save'),
                  label: 'Save',
                  loading: _saving,
                  variant: CampusButtonVariant.outline,
                  onPressed: _changed ? _saveSettings : null,
                ),
                const SizedBox(height: 12),
              ] else ...<Widget>[
                Text('Faculty: ${preview.facultyName}', style: text.bodyMedium),
                const SizedBox(height: 8),
              ],
              Text(
                'Reviewed by: ${preview.academicHeadName ?? 'blank line'} '
                '(Head of Academic Programs)',
                style: text.bodySmall,
              ),
              Text(
                'Approved by: ${preview.campusDirectorName ?? 'blank line'} '
                '(Campus Director)',
                style: text.bodySmall,
              ),
              Text(
                'An administrator sets these names in Institution Settings.',
                style: small,
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        FacultySectionTitle(
          title:
              'Classes held in ${monitoringMonthLabel(preview.month)} '
              '(${preview.classes.length})',
        ),
        if (preview.classes.isNotEmpty) ...<Widget>[
          _monthFigures(context, preview),
          const SizedBox(height: 8),
        ],
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Text(
            'For each online class, paste its meeting link here and the '
            'platform fills in by itself. Face-to-face classes print N/A. A '
            'class can be marked “Held online” only if no student checked in '
            'in the room.',
            style: small,
          ),
        ),
        if (savedMeeting.isNotEmpty) ...<Widget>[
          CampusCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  'Online classes without their own meeting use this section’s '
                  'saved one: $savedMeeting',
                  style: text.bodySmall,
                ),
                if (preview.canEdit)
                  TextButton(
                    key: const ValueKey<String>('monitoring-remove-meeting'),
                    onPressed: _saving ? null : _removeSectionMeeting,
                    child: const Text('Remove'),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 8),
        ],
        if (_loading) const FacultyLoading(),
        if (preview.notHeld > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              '${preview.notHeld} scheduled '
              '${preview.notHeld == 1 ? 'class was' : 'classes were'} not held, '
              'so the form leaves ${preview.notHeld == 1 ? 'it' : 'them'} out.',
              style: small,
            ),
          ),
        if (preview.classes.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 20),
            child: Text(
              'No classes were held this month.',
              textAlign: TextAlign.center,
              style: small,
            ),
          ),
        for (final item in preview.classes)
          if (_drafts[item.sessionId] case final draft?) ...<Widget>[
            MonthClassCard(
              key: ValueKey<String>('monitoring-class-${item.sessionId}'),
              draft: draft,
              label: _classLabel(item),
              canEdit: preview.canEdit,
              onChanged: () => setState(() {}),
              onCopyMeeting:
                  preview.canEdit &&
                      draft.online &&
                      draft.link.text.trim().isNotEmpty &&
                      !draft.hasProblem &&
                      _missingLink.any((other) => other != draft)
                  ? () => _copyMeeting(draft)
                  : null,
              onDetails: () => _editClass(item),
              onProof: () => _openProof(item),
              onClassForm: () =>
                  downloadClassMonitoringForm(context, ref, item.sessionId),
            ),
            const SizedBox(height: 8),
          ],
        const SizedBox(height: 4),
        SwitchListTile(
          key: const ValueKey<String>('monitoring-sheets'),
          contentPadding: EdgeInsets.zero,
          title: const Text('Attach each class’s monitoring form'),
          subtitle: Text(
            'Adds the full class lists after the table. Check-in times stand '
            'where signatures would be.',
            style: small,
          ),
          value: _attachSheets,
          onChanged: (value) => setState(() => _attachSheets = value),
        ),
        if (attention > 0)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              '$attention ${attention == 1 ? 'class has' : 'classes have'} '
              'something to check. You can still download.',
              style: warning,
            ),
          ),
        if (_changed)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              'Save your name first, or the download uses the old one.',
              style: warning,
            ),
          ),
        if (_changedMeetings.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              'Save your meeting changes first, or the download uses the old '
              'ones.',
              style: warning,
            ),
          ),
        CampusButton(
          key: const ValueKey<String>('monitoring-download'),
          label: _downloading
              ? 'Preparing the PDF…'
              : 'Download monthly form (PDF)',
          icon: Icons.picture_as_pdf_outlined,
          loading: _downloading,
          onPressed: _loading || preview.classes.isEmpty ? null : _download,
        ),
        const SizedBox(height: 8),
        CampusButton(
          key: const ValueKey<String>('monitoring-csv'),
          label: 'Excel (CSV)',
          icon: Icons.table_view_outlined,
          variant: CampusButtonVariant.outline,
          loading: _downloadingCsv,
          onPressed: _loading || preview.classes.isEmpty ? null : _downloadCsv,
        ),
      ],
    );
  }
}
