import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';
import 'faculty_shell.dart';
import 'meeting_fields.dart';

/// Downloads one class's monitoring form (the class list with check-in times
/// where signatures would be) and opens the share sheet.
Future<void> downloadClassMonitoringForm(
  BuildContext context,
  WidgetRef ref,
  String sessionId,
) async {
  CampusToast.showIn(context, 'Preparing the monitoring form.');
  try {
    final download = await ref
        .read(monitoringFormApiProvider)
        .classForm(sessionId);
    if (!context.mounted) return;
    await shareDownload(context, download);
  } on ApiRequestError catch (error) {
    if (!context.mounted) return;
    CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
  }
}

/// The class screen's card: add the class details, then download the form.
class ClassMonitoringFormCard extends ConsumerWidget {
  const ClassMonitoringFormCard({
    super.key,
    required this.sessionId,
    required this.label,
  });

  final String sessionId;

  /// The class's date and time, shown on the details sheet.
  final String label;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return CampusCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            'CLASS MONITORING FORM',
            style: text.labelSmall?.copyWith(
              fontWeight: FontWeight.w800,
              letterSpacing: 0.8,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            'Your class list with each student’s check-in time where their '
            'signature would be.',
            style: text.bodySmall?.copyWith(color: tokens.muted),
          ),
          const SizedBox(height: 12),
          Row(
            children: <Widget>[
              Expanded(
                child: CampusButton(
                  key: const ValueKey<String>('cockpit-class-details'),
                  label: 'Class details',
                  variant: CampusButtonVariant.outline,
                  onPressed: () async {
                    final saved = await showClassDetailsSheet(
                      context,
                      sessionId: sessionId,
                      label: label,
                    );
                    if (saved && context.mounted) {
                      CampusToast.showIn(
                        context,
                        'Class details saved.',
                        tone: CampusToastTone.success,
                      );
                    }
                  },
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: CampusButton(
                  key: const ValueKey<String>('cockpit-class-form'),
                  label: 'Download form',
                  onPressed: () =>
                      downloadClassMonitoringForm(context, ref, sessionId),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Edits what a professor writes about one class. Returns true when saved.
/// Attendance is not touched.
Future<bool> showClassDetailsSheet(
  BuildContext context, {
  required String sessionId,
  required String label,
}) async {
  final saved = await showCampusBottomSheet<bool>(
    context,
    title: 'Class details',
    maxHeight: MediaQuery.sizeOf(context).height * 0.75,
    child: _ClassDetailsForm(sessionId: sessionId, label: label),
  );
  return saved ?? false;
}

class _ClassDetailsForm extends ConsumerStatefulWidget {
  const _ClassDetailsForm({required this.sessionId, required this.label});

  final String sessionId;
  final String label;

  @override
  ConsumerState<_ClassDetailsForm> createState() => _ClassDetailsFormState();
}

class _ClassDetailsFormState extends ConsumerState<_ClassDetailsForm> {
  final TextEditingController _platform = TextEditingController();
  final TextEditingController _link = TextEditingController();
  final TextEditingController _activities = TextEditingController();
  final TextEditingController _strategy = TextEditingController();
  ClassDetailsView? _view;
  String? _failure;
  bool _saving = false;
  bool _heldOnline = false;

  /// An online class, or a face-to-face record being marked as held online.
  bool get _online => (_view?.online ?? false) || _heldOnline;

  /// Offered only when no student checked in, or when already marked.
  bool get _canMarkHeldOnline {
    final view = _view;
    return view != null &&
        !view.online &&
        (view.canMarkHeldOnline || view.details.heldOnline);
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _platform.dispose();
    _link.dispose();
    _activities.dispose();
    _strategy.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final view = await ref
          .read(monitoringFormApiProvider)
          .classDetails(widget.sessionId);
      if (!mounted) return;
      _platform.text = view.details.onlinePlatform ?? '';
      _link.text = view.details.meetingLink ?? '';
      _activities.text = view.details.activities ?? '';
      _strategy.text = view.details.teachingStrategy ?? '';
      setState(() {
        _view = view;
        _heldOnline = view.details.heldOnline;
      });
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _failure = error.message);
    }
  }

  String? get _linkProblem => _online ? meetingLinkIssue(_link.text) : null;

  Future<void> _save() async {
    if (_saving || _linkProblem != null) return;
    setState(() {
      _saving = true;
      _failure = null;
    });
    try {
      await ref
          .read(monitoringFormApiProvider)
          .saveClassDetails(
            widget.sessionId,
            // A face-to-face class has no meeting to send.
            onlinePlatform: _online ? _platform.text.trim() : null,
            meetingLink: _online ? _link.text.trim() : null,
            heldOnline: _canMarkHeldOnline ? _heldOnline : null,
            activities: _activities.text.trim(),
            teachingStrategy: _strategy.text.trim(),
          );
      if (mounted) Navigator.of(context).pop(true);
    } on ApiRequestError catch (error) {
      if (mounted) {
        setState(() {
          _saving = false;
          _failure = error.message;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final small = Theme.of(
      context,
    ).textTheme.bodySmall?.copyWith(color: tokens.muted);
    final view = _view;
    if (view == null) {
      return _failure == null
          ? const FacultyLoading()
          : Text(_failure!, style: small);
    }
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          '${widget.label}. Printed on this class’s monitoring form.',
          style: small,
        ),
        const SizedBox(height: 12),
        Text(
          _online ? 'ONLINE CLASS' : 'FACE TO FACE CLASS',
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            fontWeight: FontWeight.w800,
            letterSpacing: 0.8,
          ),
        ),
        if (_canMarkHeldOnline)
          CheckboxListTile(
            key: const ValueKey<String>('class-details-held-online'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _heldOnline,
            onChanged: view.canEdit
                ? (value) => setState(() => _heldOnline = value ?? false)
                : null,
            title: const Text('Held online'),
            subtitle: Text(
              'Turn on if this class was recorded as face to face but really '
              'met online, for example an imported class.',
              style: small,
            ),
          ),
        const SizedBox(height: 8),
        if (_online)
          MeetingFields(
            link: _link,
            platform: _platform,
            onChanged: () => setState(() {}),
            hint: view.online && view.defaultLink != null
                ? 'Left empty, the form uses this section’s saved link: '
                      '${view.defaultLink}'
                : view.online
                ? 'Enrolled students get a Join class button for this link.'
                : null,
          )
        else
          Text('Platform and meeting link print as N/A.', style: small),
        const SizedBox(height: 10),
        CampusTextField(
          key: const ValueKey<String>('class-details-activities'),
          controller: _activities,
          label: 'Activities (one per line)',
          hint: 'Discussion of lesson',
          minLines: 3,
          maxLines: 5,
          textCapitalization: TextCapitalization.sentences,
          maxLength: MonitoringFormLimits.activities,
        ),
        const SizedBox(height: 10),
        CampusTextField(
          key: const ValueKey<String>('class-details-strategy'),
          controller: _strategy,
          label: 'Teaching strategy used',
          hint: 'Lecture-discussion method',
          minLines: 1,
          maxLines: 3,
          textCapitalization: TextCapitalization.sentences,
          maxLength: MonitoringFormLimits.teachingStrategy,
        ),
        if (_failure != null) ...<Widget>[
          const SizedBox(height: 10),
          Text(
            _failure!,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: Theme.of(context).colorScheme.error,
            ),
          ),
        ],
        const SizedBox(height: 14),
        if (view.canEdit)
          CampusButton(
            key: const ValueKey<String>('class-details-save'),
            label: 'Save details',
            loading: _saving,
            onPressed: _linkProblem == null ? _save : null,
          ),
      ],
    );
  }
}
