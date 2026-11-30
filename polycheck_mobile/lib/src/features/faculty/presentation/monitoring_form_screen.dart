import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/polycheck_core.dart';
import 'widgets/class_monitoring_form.dart';
import 'widgets/faculty_shell.dart';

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

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _load([String? month]) async {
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
    await _load(_preview?.month);
  }

  static String _classLabel(MonitoringClass item) =>
      '${formatDisplayDate(item.date)} · ${formatTimeRange(item.startTime, item.endTime)}';

  @override
  Widget build(BuildContext context) {
    final preview = _preview;
    return FacultyScaffold(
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
          : FacultyPageBody(child: _content(context, preview)),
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
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Text(
            'Online or face to face comes from each class. Paste an online '
            'class’s meeting link in its Class details; face-to-face classes '
            'print N/A.',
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
        for (final item in preview.classes) ...<Widget>[
          CampusCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  _classLabel(item),
                  style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 2),
                Text(item.attendance.line, style: text.bodySmall),
                const SizedBox(height: 4),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      border: Border.all(color: tokens.borderSubtle),
                    ),
                    child: Text(
                      item.online ? 'ONLINE DELIVERY' : 'FACE TO FACE',
                      style: text.labelSmall?.copyWith(
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.6,
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  item.online
                      ? <String>[
                          item.platform ?? 'No platform yet',
                          item.meetingLink ?? 'no link yet',
                        ].join(' · ')
                      : item.room ?? '',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: small,
                ),
                for (final note in item.warnings)
                  Padding(
                    padding: const EdgeInsets.only(top: 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Icon(
                          Icons.warning_amber_outlined,
                          size: 14,
                          color: warning?.color,
                        ),
                        const SizedBox(width: 4),
                        Expanded(child: Text(note, style: warning)),
                      ],
                    ),
                  ),
                Wrap(
                  spacing: 8,
                  children: <Widget>[
                    if (preview.canEdit)
                      TextButton.icon(
                        key: ValueKey<String>(
                          'monitoring-details-${item.sessionId}',
                        ),
                        onPressed: () => _editClass(item),
                        icon: const Icon(Icons.edit_outlined, size: 16),
                        label: const Text('Class details'),
                      ),
                    TextButton.icon(
                      key: ValueKey<String>(
                        'monitoring-class-form-${item.sessionId}',
                      ),
                      onPressed: () => downloadClassMonitoringForm(
                        context,
                        ref,
                        item.sessionId,
                      ),
                      icon: const Icon(Icons.assignment_outlined, size: 16),
                      label: const Text('Class form'),
                    ),
                  ],
                ),
              ],
            ),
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
        CampusButton(
          key: const ValueKey<String>('monitoring-download'),
          label: _downloading
              ? 'Preparing the PDF…'
              : 'Download monthly form (PDF)',
          icon: Icons.picture_as_pdf_outlined,
          loading: _downloading,
          onPressed: _loading || preview.classes.isEmpty ? null : _download,
        ),
      ],
    );
  }
}
