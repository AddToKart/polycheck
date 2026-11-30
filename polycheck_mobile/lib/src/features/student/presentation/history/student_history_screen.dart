import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:polycheck_mobile/src/core/polycheck_core.dart';

import '../../data/student_dispute_options.dart';
import '../../data/student_excuses.dart';
import '../../data/student_providers.dart';
import '../common/student_app_bar_actions.dart';
import 'student_dispute_dialog.dart';
import 'student_excuse_dialog.dart';

const List<AttendanceStatus> _historyStatuses = <AttendanceStatus>[
  AttendanceStatus.present,
  AttendanceStatus.late,
  AttendanceStatus.incomplete,
  AttendanceStatus.absent,
  AttendanceStatus.excused,
  AttendanceStatus.pending,
  AttendanceStatus.disputed,
];

class StudentHistoryScreen extends ConsumerStatefulWidget {
  const StudentHistoryScreen({super.key});

  @override
  ConsumerState<StudentHistoryScreen> createState() =>
      _StudentHistoryScreenState();
}

class _StudentHistoryScreenState extends ConsumerState<StudentHistoryScreen> {
  AttendanceStatus? _status;
  String _query = '';
  String _term = '';
  String _subjectId = '';
  String _from = '';
  String _to = '';
  int _page = 1;

  /// Any change to what is listed starts again from the first page.
  void _change(VoidCallback change) => setState(() {
    change();
    _page = 1;
  });

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final attendanceAsync = ref.watch(myAttendanceProvider);
    final sectionsAsync = ref.watch(studentSectionsProvider);
    final subjectsAsync = ref.watch(studentSubjectsProvider);
    final records = attendanceAsync.value ?? const <AttendanceRecord>[];
    final sections = sectionsAsync.value ?? const <Section>[];
    final subjects = subjectsAsync.value ?? const <String, Subject>{};
    final sectionsById = <String, Section>{
      for (final section in sections) section.id: section,
    };
    // Everything but the status, so each status tab can show how many it holds.
    final scoped = _scopedRecords(records, sectionsById, subjects);
    final filtered = _status == null
        ? scoped
        : scoped.where((record) => record.status == _status).toList();
    final page = ListPage<AttendanceRecord>(filtered, _page, size: 20);
    final filtering =
        _status != null ||
        _query.isNotEmpty ||
        _term.isNotEmpty ||
        _subjectId.isNotEmpty ||
        _from.isNotEmpty ||
        _to.isNotEmpty;

    return Scaffold(
      appBar: CampusHeader(
        title: 'Attendance history',
        subtitle: 'Review and report a record',
        actions: StudentAppBarActions.build(context),
      ),
      body: RefreshIndicator(
        color: tokens.maroon,
        onRefresh: () async {
          ref.invalidate(myAttendanceProvider);
          ref.invalidate(studentSectionsProvider);
          ref.invalidate(studentSubjectsProvider);
        },
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
          children: <Widget>[
            StatusTabs(
              value: _status?.wire ?? '',
              onChanged: (value) =>
                  _change(() => _status = AttendanceStatus.tryParse(value)),
              tabs: [
                StatusTab('', 'All', scoped.length),
                for (final status in _historyStatuses)
                  StatusTab(
                    status.wire,
                    attendanceStatusLabels[status]!,
                    scoped.where((record) => record.status == status).length,
                  ),
              ],
            ),
            const SizedBox(height: 10),
            ListControls(
              query: _query,
              searchHint: 'Subject or section',
              onQueryChanged: (value) => _change(() => _query = value),
              filters: () => [
                ListFilter(
                  id: 'term',
                  label: 'Term',
                  allLabel: 'All terms',
                  value: _term,
                  options: [
                    for (final term in listTerms(
                      sections.map((section) => section.semester),
                    ))
                      ListOption(term.key, term.label),
                  ],
                  onChanged: (value) => _change(() => _term = value),
                ),
                ListFilter(
                  id: 'subject',
                  label: 'Subject',
                  allLabel: 'All subjects',
                  value: _subjectId,
                  options: [
                    for (final id in {
                      for (final section in sections) section.subjectId,
                    })
                      ListOption(id, subjects[id]?.name ?? 'Subject'),
                  ],
                  onChanged: (value) => _change(() => _subjectId = value),
                ),
                dateFilter(
                  context,
                  from: _from,
                  to: _to,
                  recentDays: true,
                  onChanged: (from, to) => _change(() {
                    _from = from;
                    _to = to;
                  }),
                ),
              ],
              onClear: () => _change(() {
                _status = null;
                _query = '';
                _term = '';
                _subjectId = '';
                _from = '';
                _to = '';
              }),
            ),
            const SizedBox(height: 12),
            if (attendanceAsync.isLoading && records.isEmpty)
              const CampusLoading(label: 'Loading attendance…')
            else if (filtered.isEmpty)
              CampusCard(
                child: CampusEmptyState(
                  icon: Icons.search_off,
                  title: 'No records in this view',
                  message: filtering
                      ? 'No records match the selected filters.'
                      : 'Your attendance records will appear after your first check-in.',
                ),
              )
            else
              for (final record in page.items) ...<Widget>[
                _HistoryCard(
                  record: record,
                  section: sectionsById[record.sectionId],
                  subject: _subjectFor(record, sectionsById, subjects),
                  onTap: () => _showRecordActions(
                    context,
                    ref,
                    record,
                    _subjectFor(record, sectionsById, subjects),
                    sectionsById[record.sectionId],
                  ),
                ),
                const SizedBox(height: 10),
              ],
            ListPager(
              page: page,
              onChanged: (value) => setState(() => _page = value),
            ),
          ],
        ),
      ),
    );
  }

  List<AttendanceRecord> _scopedRecords(
    List<AttendanceRecord> records,
    Map<String, Section> sectionsById,
    Map<String, Subject> subjects,
  ) {
    final scoped = <AttendanceRecord>[];
    for (final record in records) {
      final section = sectionsById[record.sectionId];
      if (_term.isNotEmpty && parseTerm(section?.semester)?.key != _term) {
        continue;
      }
      if (_subjectId.isNotEmpty && section?.subjectId != _subjectId) continue;
      if (_from.isNotEmpty || _to.isNotEmpty) {
        final at = DateTime.tryParse(record.timestamp);
        if (at != null) {
          final day = formatCampusDate(at);
          if (_from.isNotEmpty && day.compareTo(_from) < 0) continue;
          if (_to.isNotEmpty && day.compareTo(_to) > 0) continue;
        }
      }
      if (!matchesQuery(_query, [
        _subjectFor(record, sectionsById, subjects),
        section?.section,
        section?.course,
      ])) {
        continue;
      }
      scoped.add(record);
    }
    scoped.sort((a, b) => b.timestamp.compareTo(a.timestamp));
    return scoped;
  }

  String _subjectFor(
    AttendanceRecord record,
    Map<String, Section> sectionsById,
    Map<String, Subject> subjects,
  ) {
    final section = sectionsById[record.sectionId];
    if (section == null) return record.sectionId;
    final subject = subjects[section.subjectId];
    final name = subject?.name.trim() ?? '';
    return name.isNotEmpty ? name : section.section;
  }

  Future<void> _showRecordActions(
    BuildContext context,
    WidgetRef ref,
    AttendanceRecord record,
    String subjectName,
    Section? section,
  ) async {
    final tokens = BrandTheme.of(context);
    await showCampusBottomSheet<void>(
      context,
      title: subjectName,
      child: Builder(
        builder: (sheetContext) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              Row(
                children: <Widget>[
                  if (record.isSynced)
                    CampusStatusBadge(status: record.status)
                  else
                    Text(
                      'Saved on device · awaiting confirmation',
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                        color: tokens.isDark ? tokens.gold : tokens.maroon,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  const Spacer(),
                  Text(
                    _formatRecordTime(record.timestamp),
                    style: Theme.of(
                      context,
                    ).textTheme.labelSmall?.copyWith(color: tokens.muted),
                  ),
                ],
              ),
              if (record.importId != null)
                Padding(
                  padding: const EdgeInsets.only(top: 6),
                  child: Text(
                    'Imported by professor',
                    style: Theme.of(
                      context,
                    ).textTheme.labelSmall?.copyWith(color: tokens.muted),
                  ),
                ),
              const SizedBox(height: 10),
              if (section != null)
                Text(
                  formatSectionHeading(
                    section: section.section,
                    course: section.course,
                  ),
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                ),
              if (record.excuseStatus != null) ...<Widget>[
                const SizedBox(height: 8),
                Text(
                  'Excuse ${excuseStatusLabel(record.excuseStatus)}'
                  '${record.excuseReason != null ? ' · ${excuseReasonLabel(record.excuseReason)}' : ''}',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: tokens.onSurface,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
              if (record.excuseReviewNote?.trim().isNotEmpty ==
                  true) ...<Widget>[
                const SizedBox(height: 4),
                Text(
                  'Review note: ${record.excuseReviewNote}',
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                ),
              ],
              if (record.disputeDescription?.trim().isNotEmpty ==
                  true) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  'Reported: ${record.disputeDescription}',
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                ),
              ],
              const SizedBox(height: 16),
              if (isExcuseEligible(record)) ...<Widget>[
                CampusButton(
                  label: record.excuseStatus == ExcuseStatus.rejected
                      ? 'Request excuse again'
                      : 'Request excuse',
                  icon: Icons.assignment_turned_in_outlined,
                  onPressed: () {
                    Navigator.of(sheetContext).pop();
                    _openExcuseDialog(context, ref, record);
                  },
                ),
                const SizedBox(height: 8),
              ],
              CampusButton(
                label: record.status == AttendanceStatus.disputed
                    ? 'Dispute already sent'
                    : 'Report issue',
                icon: Icons.flag_outlined,
                variant: CampusButtonVariant.outline,
                onPressed:
                    record.isSynced &&
                        record.status != AttendanceStatus.disputed
                    ? () {
                        Navigator.of(sheetContext).pop();
                        _openDisputeDialog(context, ref, record);
                      }
                    : null,
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _openDisputeDialog(
    BuildContext context,
    WidgetRef ref,
    AttendanceRecord record,
  ) async {
    await showDialog<bool>(
      context: context,
      builder: (_) => StudentDisputeDialog(
        onSubmit: (reason, description) async {
          try {
            await ref
                .read(disputesApiProvider)
                .submitDispute(
                  recordId: record.id,
                  reason: reason,
                  description: description,
                );
            ref.invalidate(myAttendanceProvider);
            if (context.mounted) {
              CampusToast.showIn(
                context,
                'Issue reported. Your instructor can now review it.',
                tone: CampusToastTone.success,
              );
            }
            return null;
          } on ApiRequestError catch (error) {
            return describeDisputeSubmitError(error);
          } on Object {
            return disputeSubmitFallbackMessage;
          }
        },
      ),
    );
  }

  Future<void> _openExcuseDialog(
    BuildContext context,
    WidgetRef ref,
    AttendanceRecord record,
  ) async {
    await showDialog<bool>(
      context: context,
      builder: (_) => StudentExcuseDialog(
        onSubmit: (reason, description, evidenceData) async {
          try {
            await ref
                .read(attendanceApiProvider)
                .requestExcuse(
                  record.id,
                  reason: reason,
                  description: description,
                  evidenceData: evidenceData,
                );
            ref.invalidate(myAttendanceProvider);
            if (context.mounted) {
              CampusToast.showIn(
                context,
                'Excuse requested. Your instructor will review it.',
                tone: CampusToastTone.success,
              );
            }
            return null;
          } on ApiRequestError catch (error) {
            return error.message.trim().isEmpty
                ? 'Unable to request an excuse. Try again.'
                : error.message.trim();
          } on Object {
            return 'Unable to request an excuse. Try again.';
          }
        },
      ),
    );
  }
}

class _HistoryCard extends StatelessWidget {
  const _HistoryCard({
    required this.record,
    required this.subject,
    required this.onTap,
    this.section,
  });

  final AttendanceRecord record;
  final String subject;
  final Section? section;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final style = attendanceStatusStyle(record.status, isDark: tokens.isDark);
    return CampusCard(
      onTap: onTap,
      semanticLabel: 'Open $subject attendance record',
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Container(
            width: 40,
            height: 40,
            decoration: BoxDecoration(
              color: tokens.maroon.withValues(
                alpha: tokens.isDark ? 0.22 : 0.05,
              ),
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Icon(
              style.icon,
              size: 19,
              color: tokens.isDark ? tokens.gold : tokens.maroon,
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  subject,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: tokens.onSurface,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  section == null
                      ? record.sectionId
                      : formatSectionHeading(
                          section: section!.section,
                          course: section!.course,
                        ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(
                    context,
                  ).textTheme.labelSmall?.copyWith(color: tokens.muted),
                ),
                const SizedBox(height: 2),
                Text(
                  _formatRecordTime(record.timestamp),
                  style: Theme.of(
                    context,
                  ).textTheme.labelSmall?.copyWith(color: tokens.muted),
                ),
                if (record.excuseStatus != null) ...<Widget>[
                  const SizedBox(height: 5),
                  Text(
                    'EXCUSE ${excuseStatusLabel(record.excuseStatus).toUpperCase()}',
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.isDark ? tokens.gold : tokens.maroon,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 0.6,
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 6),
          if (record.isSynced)
            CampusStatusBadge(status: record.status, dense: true)
          else
            Text(
              'Pending sync',
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.isDark ? tokens.gold : tokens.maroon,
                fontWeight: FontWeight.w700,
              ),
            ),
        ],
      ),
    );
  }
}

String _formatRecordTime(String raw) => formatDateTime(raw);
