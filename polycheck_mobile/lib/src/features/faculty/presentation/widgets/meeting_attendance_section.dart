import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/api/api_providers.dart';
import '../../../../core/api/meeting_attendance_api.dart';
import '../../../../core/network/api_error.dart';
import '../../../../core/theme/brand_theme.dart';
import '../../../../core/utils/display_format.dart';
import '../../../../core/widgets/campus_button.dart';
import '../../../../core/widgets/campus_toast.dart';
import '../../../../core/widgets/page_parts.dart';

/// Who was in the Google Meet or Teams meeting of an online class, and when.
/// A report only: attendance marks still come from the QR checkpoints.
/// Connecting a Google or Microsoft account happens on the website (Profile →
/// Meeting accounts); the app reads with it once connected.
class MeetingAttendanceSection extends ConsumerStatefulWidget {
  const MeetingAttendanceSection({
    super.key,
    required this.sessionId,
    required this.meetingLink,
  });

  final String sessionId;
  final String? meetingLink;

  @override
  ConsumerState<MeetingAttendanceSection> createState() =>
      _MeetingAttendanceSectionState();
}

class _MeetingAttendanceSectionState
    extends ConsumerState<MeetingAttendanceSection> {
  List<MeetingReportView>? _reports;
  List<MeetingConnectionView> _connections = const <MeetingConnectionView>[];
  String? _busy;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final api = ref.read(meetingAttendanceApiProvider);
    try {
      final reports = await api.reports(widget.sessionId);
      final connections = await api.connections().catchError(
        (_) => const <MeetingConnectionView>[],
      );
      if (!mounted) return;
      setState(() {
        _reports = reports;
        _connections = connections;
        _error = null;
      });
    } on ApiRequestError catch (error) {
      if (mounted) {
        setState(() {
          _reports ??= const <MeetingReportView>[];
          _error = error.message;
        });
      }
    }
  }

  Future<void> _run(
    String key,
    Future<MeetingReportView?> Function() work,
  ) async {
    if (_busy != null) return;
    setState(() {
      _busy = key;
      _error = null;
    });
    try {
      final report = await work();
      if (report != null && mounted) {
        setState(() => _reports = <MeetingReportView>[report, ...?_reports]);
        CampusToast.showIn(
          context,
          '${report.students.length} student(s) found in the meeting.',
          tone: CampusToastTone.success,
        );
      }
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    } on FormatException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Future<MeetingReportView?> _upload() async {
    const files = XTypeGroup(
      label: 'Attendance files',
      extensions: <String>['csv', 'tsv', 'txt'],
      mimeTypes: <String>[
        'text/csv',
        'text/comma-separated-values',
        'text/tab-separated-values',
        'text/plain',
      ],
    );
    final file = await openFile(acceptedTypeGroups: <XTypeGroup>[files]);
    if (file == null) return null;
    if (await file.length() > 3 * 1024 * 1024) {
      throw const FormatException('The file is larger than 3 MB.');
    }
    final content = decodeMeetingFile(await file.readAsBytes());
    if (content.trim().isEmpty) {
      throw const FormatException('The file is empty.');
    }
    return ref
        .read(meetingAttendanceApiProvider)
        .upload(widget.sessionId, fileName: file.name, content: content);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final provider = meetingProviderOfLink(widget.meetingLink);
    final connection = _connections
        .where((item) => item.provider == provider)
        .firstOrNull;
    final report = _reports?.firstOrNull;
    return TitledPanel(
      key: const ValueKey<String>('meeting-attendance-section'),
      title: 'Meeting attendance',
      description: 'Who was in the Meet or Teams meeting. A report only.',
      icon: Icons.videocam_outlined,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          CampusButton(
            key: const ValueKey<String>('meeting-upload'),
            label: _busy == 'upload' ? 'Reading…' : 'Upload attendance file',
            icon: Icons.upload_file,
            loading: _busy == 'upload',
            onPressed: _busy == null ? () => _run('upload', _upload) : null,
          ),
          if (provider != null &&
              connection != null &&
              connection.available &&
              connection.connected) ...<Widget>[
            const SizedBox(height: 8),
            CampusButton(
              key: const ValueKey<String>('meeting-fetch'),
              label: 'Get from ${meetingProviderLabels[provider]}',
              icon: Icons.cloud_download_outlined,
              variant: CampusButtonVariant.outline,
              loading: _busy == 'fetch',
              onPressed: _busy == null
                  ? () => _run(
                      'fetch',
                      () => ref
                          .read(meetingAttendanceApiProvider)
                          .fetchConnected(widget.sessionId),
                    )
                  : null,
            ),
          ],
          const SizedBox(height: 6),
          Text(
            provider != null && connection != null && !connection.connected
                ? 'To read it straight from ${meetingProviderLabels[provider]}, '
                      'connect your account on the website: Profile → Meeting '
                      'accounts.'
                : 'Teams: meeting chat → Attendance → Download. Meet: the '
                      'attendance sheet in Drive → Download → CSV.',
            style: text.bodySmall?.copyWith(color: tokens.muted),
          ),
          if (_error != null) ...<Widget>[
            const SizedBox(height: 8),
            Text(
              _error!,
              key: const ValueKey<String>('meeting-error'),
              style: text.bodySmall?.copyWith(color: const Color(0xFFB91C1C)),
            ),
          ],
          const SizedBox(height: 12),
          if (_reports == null)
            Text('Loading…', style: text.bodySmall)
          else if (report == null)
            Text(
              'No meeting report yet for this class.',
              style: text.bodySmall?.copyWith(color: tokens.muted),
            )
          else
            _ReportView(report: report),
        ],
      ),
    );
  }
}

class _ReportView extends StatelessWidget {
  const _ReportView({required this.report});

  final MeetingReportView report;

  String _time(String? iso) => iso == null ? '—' : formatTimeOfDay(iso);

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final students = report.students;
    return Column(
      key: const ValueKey<String>('meeting-report'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          '${meetingProviderLabels[report.provider] ?? 'Meeting'} · '
          '${report.source == 'upload' ? 'uploaded file' : 'connected account'} · '
          '${formatDateTime(report.createdAt)}',
          style: text.labelSmall?.copyWith(color: tokens.muted),
        ),
        const SizedBox(height: 8),
        SummaryTiles(
          figures: <SummaryFigure>[
            SummaryFigure(
              'In the meeting',
              '${students.length}/${students.length + report.notInMeeting.length}',
              icon: Icons.groups_outlined,
            ),
            SummaryFigure(
              'Not found',
              '${report.notInMeeting.length}',
              icon: Icons.person_off_outlined,
            ),
          ],
        ),
        const SizedBox(height: 10),
        for (final person in <MeetingParticipantView>[
          ...students,
          ...report.others,
        ])
          Container(
            padding: const EdgeInsets.symmetric(vertical: 8),
            decoration: BoxDecoration(
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        person.studentName ?? person.displayName,
                        style: text.bodyMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      Text(
                        person.studentId == null
                            ? 'Not on the class list'
                            : '${_time(person.firstJoin)} – ${_time(person.lastLeave)}',
                        style: text.labelSmall?.copyWith(color: tokens.muted),
                      ),
                    ],
                  ),
                ),
                Text(
                  '${person.minutes} min'
                  '${person.joins > 1 ? ' · ${person.joins} joins' : ''}',
                  style: text.labelSmall?.copyWith(fontWeight: FontWeight.w700),
                ),
              ],
            ),
          ),
        if (report.notInMeeting.isNotEmpty) ...<Widget>[
          const SizedBox(height: 10),
          Text(
            'Not found in the meeting: ${report.notInMeeting.join(' · ')}',
            key: const ValueKey<String>('meeting-not-found'),
            style: text.bodySmall,
          ),
        ],
      ],
    );
  }
}
