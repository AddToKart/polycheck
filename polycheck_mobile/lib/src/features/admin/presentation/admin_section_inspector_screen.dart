import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import '../../../core/widgets/photo_report_button.dart';
import '../../faculty/data/session_list.dart';
import '../../faculty/data/session_wizard.dart';
import '../../faculty/presentation/widgets/attendance_report_sheet.dart';
import '../../faculty/presentation/widgets/faculty_shell.dart';

/// Super-admin section inspector: the descriptive, strictly read-only view of
/// one class — who teaches it, which course, room and schedule, the join-code
/// state, the roster with attendance totals, and its meetings. Mirrors the
/// web `AdminSectionInspector`: no classroom controls live here; enrollment,
/// overrides and session management stay with the professor and are audited
/// server-side. The console only extracts documents.
class AdminSectionInspectorScreen extends ConsumerStatefulWidget {
  const AdminSectionInspectorScreen({super.key, required this.sectionId});

  final String sectionId;

  @override
  ConsumerState<AdminSectionInspectorScreen> createState() =>
      _AdminSectionInspectorScreenState();
}

enum _Load { loading, ready, error }

class _AdminSectionInspectorScreenState
    extends ConsumerState<AdminSectionInspectorScreen> {
  _Load _state = _Load.loading;
  String? _error;
  Section? _section;
  Subject? _subject;
  List<SectionStudent> _roster = const <SectionStudent>[];
  List<Session> _sessions = const <Session>[];
  bool _exporting = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (!mounted) return;
    setState(() {
      _error = null;
      if (_section == null) _state = _Load.loading;
    });
    try {
      final sectionsApi = ref.read(sectionsApiProvider);
      final section = await sectionsApi.getSection(widget.sectionId);
      final results = await Future.wait<Object?>(<Future<Object?>>[
        sectionsApi.getSectionStudents(widget.sectionId),
        ref.read(sessionsApiProvider).getSessions(),
        // Best effort: the header degrades gracefully without the subject.
        _trySubject(section.subjectId),
      ]);
      if (!mounted) return;
      setState(() {
        _section = section;
        _roster =
            results[0] as List<SectionStudent>? ?? const <SectionStudent>[];
        _sessions = (results[1] as List<Session>? ?? const <Session>[])
            .where((session) => session.sectionId == section.id)
            .toList(growable: false);
        _subject = results[2] as Subject?;
        _state = _Load.ready;
      });
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() {
        _state = _Load.error;
        _error = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _state = _Load.error;
        _error = 'Unable to load the section: $error';
      });
    }
  }

  /// The section payload carries no subject name; fetch it best-effort.
  Future<Subject?> _trySubject(String subjectId) async {
    try {
      return await ref.read(subjectsApiProvider).getSubject(subjectId);
    } catch (_) {
      return null;
    }
  }

  Future<void> _export(String kind, String format) async {
    if (_exporting) return;
    setState(() => _exporting = true);
    try {
      final docs = ref.read(docsApiProvider);
      final download = kind == 'master-list'
          ? await docs.masterList(widget.sectionId, format: format)
          : await docs.classRecord(widget.sectionId, format: format);
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  Future<void> _openAttendanceReport() async {
    final section = _section;
    if (section == null) return;
    final choice = await showAttendanceReportSheet(
      context,
      sectionId: section.id,
    );
    if (choice == null || !mounted) return;
    try {
      final download = await ref
          .read(docsApiProvider)
          .sectionAttendance(
            section.id,
            format: choice.format,
            range: choice.range,
            options: choice.options,
          );
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final section = _section;
    final heading = section == null
        ? 'Section'
        : formatSectionHeading(
            section: section.section,
            course: section.course,
          );

    return Scaffold(
      backgroundColor: tokens.isDark ? tokens.surface : tokens.campus,
      appBar: AppBar(
        backgroundColor: tokens.isDark ? tokens.surface : tokens.maroon,
        foregroundColor: Colors.white,
        title: Text(heading),
        actions: [
          IconButton(
            tooltip: 'Refresh',
            onPressed: _load,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: switch (_state) {
        _Load.loading => const FacultyLoading(label: 'Loading the section.'),
        _Load.error => FacultyError(message: _error ?? '', onRetry: _load),
        _Load.ready =>
          section == null
              ? const FacultyEmptyState(title: 'Section not found')
              : FacultyPageBody(
                  child: _InspectorBody(section: section, state: this),
                ),
      },
    );
  }
}

class _InspectorBody extends StatelessWidget {
  const _InspectorBody({required this.section, required this.state});

  final Section section;
  final _AdminSectionInspectorScreenState state;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final heading = formatSectionHeading(
      section: section.section,
      course: section.course,
    );
    final subject = state._subject;
    final roster = state._roster;
    final sessions = state._sessions;
    final exporting = state._exporting;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CampusCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      heading,
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  CampusBadge(
                    label: 'READ-ONLY',
                    background: tokens.isDark ? tokens.surface : tokens.campus,
                    foreground: tokens.maroon,
                    border: tokens.borderSubtle,
                    icon: Icons.verified_user_outlined,
                    dense: true,
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                [
                  if (subject != null) '${subject.name} (${subject.code})',
                  if (section.semester.isNotEmpty) section.semester,
                  '${section.studentCount} students',
                ].join(' · '),
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: tokens.muted),
              ),
              const SizedBox(height: 10),
              _InspectorRow(
                icon: Icons.person_outline,
                label: 'Professor',
                value: section.teacherName,
                detail: section.teacherEmail ?? '',
                detailIcon: Icons.mail_outline,
              ),
              _InspectorRow(
                icon: Icons.meeting_room_outlined,
                label: 'Room',
                value: section.room.isEmpty ? '—' : section.room,
              ),
              _InspectorRow(
                icon: Icons.key_outlined,
                label: 'Join code',
                value: section.enrollmentCode ?? '—',
                detail: section.enrollmentCodeExpiry == null
                    ? 'No expiry set'
                    : 'Expires ${section.enrollmentCodeExpiry}',
              ),
              if ((section.teacherDepartment ?? '').isNotEmpty)
                _InspectorRow(
                  icon: Icons.account_tree_outlined,
                  label: 'Department',
                  value: section.teacherDepartment!,
                ),
              const SizedBox(height: 6),
              for (final slot in scheduleSlotsForSection(section))
                Row(
                  children: [
                    Icon(Icons.schedule, size: 14, color: tokens.muted),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        slotLabel(slot),
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                  ],
                ),
              const SizedBox(height: 8),
              Text(
                'Classroom data is read-only here: enrollment, overrides and '
                'sessions belong to the professor and are audited.',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: tokens.muted),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        const PartHeading('Download documents'),
        const SizedBox(height: 8),
        DocumentCard(
          title: 'Attendance report',
          description: 'Who attended each class in a period you choose.',
          icon: Icons.assessment_outlined,
          child: CampusButton(
            key: const ValueKey<String>('admin-attendance-report'),
            label: 'Choose the period and export',
            icon: Icons.download_outlined,
            onPressed: state._openAttendanceReport,
          ),
        ),
        const SizedBox(height: 10),
        DocumentCard(
          title: 'Class record',
          description: 'The official grading sheet for the whole term.',
          icon: Icons.table_chart_outlined,
          child: CampusButton(
            key: const ValueKey<String>('admin-class-record-pdf'),
            label: 'Download class record',
            icon: Icons.download_outlined,
            onPressed: exporting
                ? null
                : () => state._export('class-record', 'pdf'),
          ),
        ),
        const SizedBox(height: 10),
        DocumentCard(
          title: 'Monthly monitoring form',
          description: 'The campus attendance monitoring form for one month.',
          icon: Icons.assignment_outlined,
          child: CampusButton(
            key: const ValueKey<String>('admin-monitoring-form'),
            label: 'Open monthly form',
            icon: Icons.open_in_new,
            onPressed: () => context.push(
              '/admin/sections/${Uri.encodeComponent(section.id)}'
              '/monitoring-form',
            ),
          ),
        ),
        const SizedBox(height: 10),
        DocumentCard(
          title: 'Class photos',
          description: 'Time-stamped proof that classes met, as one PDF.',
          icon: Icons.photo_library_outlined,
          child: PhotoReportButton(
            sectionId: section.id,
            label: 'Class photos PDF',
          ),
        ),
        const SizedBox(height: 10),
        DocumentCard(
          title: 'Master list',
          description: 'The official list of students enrolled in this class.',
          icon: Icons.description_outlined,
          child: CampusButton(
            key: const ValueKey<String>('admin-master-list-pdf'),
            label: 'Download master list',
            icon: Icons.download_outlined,
            onPressed: exporting
                ? null
                : () => state._export('master-list', 'pdf'),
          ),
        ),
        const SizedBox(height: 14),
        FacultySectionTitle(title: 'Roster (${roster.length})'),
        if (roster.isEmpty)
          const FacultyEmptyState(
            title: 'No students enrolled',
            icon: Icons.people_outline,
          )
        else
          for (final row in roster) _RosterCard(row: row),
        const SizedBox(height: 14),
        FacultySectionTitle(title: 'Class meetings (${sessions.length})'),
        if (sessions.isEmpty)
          const FacultyEmptyState(
            title: 'No meetings yet',
            icon: Icons.event_busy_outlined,
          )
        else
          for (final session in sessions) _MeetingCard(session: session),
      ],
    );
  }
}

class _RosterCard extends StatelessWidget {
  const _RosterCard({required this.row});

  final SectionStudent row;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final number = row.student.studentId ?? '';
    final program = row.student.program ?? '';
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: CampusCard(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    row.student.fullName,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    '$number${program.isEmpty ? '' : ' · $program'}',
                    style: Theme.of(
                      context,
                    ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                  ),
                ],
              ),
            ),
            FacultyPill(
              label:
                  'P${row.attendance.present} '
                  'L${row.attendance.late} '
                  'A${row.attendance.absent}',
            ),
          ],
        ),
      ),
    );
  }
}

class _MeetingCard extends StatelessWidget {
  const _MeetingCard({required this.session});

  final Session session;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final room = session.room ?? '';
    final status = sessionListStatus(
      session,
      formatCampusDate(),
    ).label.toLowerCase();
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: CampusCard(
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${formatDisplayDate(session.date)} · '
                    '${formatTime(session.startTime)} – '
                    '${formatTime(session.endTime)}',
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  Text(
                    '${room.isEmpty ? '' : '$room · '}$status',
                    style: Theme.of(
                      context,
                    ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                  ),
                ],
              ),
            ),
            FacultyPill(
              label: session.mode == SessionMode.online
                  ? 'ONLINE'
                  : 'IN PERSON',
            ),
          ],
        ),
      ),
    );
  }
}

class _InspectorRow extends StatelessWidget {
  const _InspectorRow({
    required this.icon,
    required this.label,
    required this.value,
    this.detail = '',
    this.detailIcon,
  });

  final IconData icon;
  final String label;
  final String value;
  final String detail;
  final IconData? detailIcon;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            icon,
            size: 16,
            color: tokens.isDark ? tokens.gold : tokens.maroon,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label.toUpperCase(),
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tokens.muted,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.7,
                  ),
                ),
                Text(
                  value,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(
                    context,
                  ).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
                ),
                if (detail.isNotEmpty)
                  Row(
                    children: [
                      if (detailIcon != null) ...[
                        Icon(detailIcon, size: 12, color: tokens.muted),
                        const SizedBox(width: 4),
                      ],
                      Expanded(
                        child: Text(
                          detail,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(
                            context,
                          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
