import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/polycheck_core.dart';
import '../data/faculty_logic.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/review_filters.dart';
import '../../../core/api/meeting_attendance_api.dart';

/// Statuses the override row may send, mirroring the backend
/// `ResolveDisputeDto.newStatus` allowlist (`disputes.controller.ts`).
///
/// `excused` is in the shared `AttendanceStatus` union but NOT in the DTO
/// allowlist, so offering it produced a 400 mid-review (DD-F6). The three
/// reviewable outcomes are exactly present / late / absent.
const List<AttendanceStatus> disputeOverrideStatuses = <AttendanceStatus>[
  AttendanceStatus.present,
  AttendanceStatus.late,
  AttendanceStatus.absent,
];

/// Teacher dispute rail: pending/resolved tabs, section filter, telemetry
/// drawer with the deterministic recommendation, Accept / Reject / Override.
class FacultyDisputesScreen extends ConsumerStatefulWidget {
  const FacultyDisputesScreen({super.key});

  @override
  ConsumerState<FacultyDisputesScreen> createState() =>
      _FacultyDisputesScreenState();
}

class _FacultyDisputesScreenState extends ConsumerState<FacultyDisputesScreen> {
  late final PagedListController<AttendanceRecord> _list =
      PagedListController<AttendanceRecord>(
        fetch: (query) =>
            ref.read(disputesApiProvider).getDisputePage(reviewRequest(query)),
        failureMessage: 'Unable to load disputes.',
      )..addListener(_redraw);
  List<Section> _sections = const <Section>[];
  List<Session> _sessions = const <Session>[];

  void _redraw() {
    if (mounted) setState(() {});
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _list.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (!mounted) return;
    await Future.wait<void>(<Future<void>>[_list.reload(), _loadLabels()]);
  }

  /// Names for the classes behind the records. The queue still works without them.
  Future<void> _loadLabels() async {
    try {
      final results = await Future.wait<Object>(<Future<Object>>[
        ref.read(sectionsApiProvider).getSections(),
        ref.read(sessionsApiProvider).getSessions(),
      ]);
      if (!mounted) return;
      setState(() {
        _sections = results[0] as List<Section>;
        _sessions = results[1] as List<Session>;
      });
    } on Object catch (_) {
      return;
    }
  }

  String _sessionLabel(String sessionId) {
    for (final session in _sessions) {
      if (session.id != sessionId) continue;
      final section = _sections.where(
        (candidate) => candidate.id == session.sectionId,
      );
      final heading = section.isEmpty
          ? 'Sec ${session.sectionId}'
          : formatSectionHeading(
              section: section.first.section,
              course: section.first.course,
            );
      return '${session.subjectName} · $heading · ${formatDisplayDate(session.date)}';
    }
    return 'Class meeting';
  }

  @override
  Widget build(BuildContext context) {
    final query = _list.query;
    final data = _list.data;
    final records = _list.items;
    final resolvedTab = query.state == 'resolved';
    final pending = _list.count('pending');
    final resolved = _list.count('resolved');
    final filtering =
        query.q.isNotEmpty ||
        reviewFilters(context, _list).any((filter) => filter.isActive);

    return FacultyScaffold(
      title: 'Disputes',
      subtitle: data == null
          ? 'Records students asked to be checked'
          : '$pending pending · $resolved resolved',
      body: _list.loading
          ? const FacultyLoading(label: 'Loading disputes.')
          : _list.error != null && data == null
          ? FacultyError(message: _list.error!, onRetry: _load)
          : FacultyPageBody(
              refresh: _load,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  StatusTabs(
                    value: resolvedTab ? 'resolved' : 'pending',
                    onChanged: (value) =>
                        _list.apply(query.copyWith(state: value)),
                    tabs: [
                      StatusTab('pending', 'Pending', pending),
                      StatusTab('resolved', 'Resolved', resolved),
                    ],
                  ),
                  const SizedBox(height: 10),
                  ListControls(
                    query: query.q,
                    searchHint: 'Student, subject or section',
                    onQueryChanged: (value) => _list.apply(
                      _list.query.copyWith(q: value),
                      typing: true,
                    ),
                    filters: () => reviewFilters(
                      context,
                      _list,
                      extra: [
                        ListFilter(
                          id: 'reason',
                          label: 'Reason',
                          allLabel: 'Any reason',
                          value: _list.query.reason,
                          options: [
                            for (final reason in DisputeReason.values)
                              ListOption(
                                reason.wire,
                                disputeReasonLabel(reason),
                              ),
                          ],
                          onChanged: (value) =>
                              _list.apply(_list.query.copyWith(reason: value)),
                        ),
                      ],
                    ),
                    sort: query.sort,
                    sortOptions: reviewSortOptions,
                    onSortChanged: (value) =>
                        _list.apply(_list.query.copyWith(sort: value)),
                    onClear: () => _list.apply(clearedReviewQuery(_list.query)),
                  ),
                  const SizedBox(height: 10),
                  if (_list.error != null) ...[
                    FacultyError(message: _list.error!, onRetry: _load),
                    const SizedBox(height: 10),
                  ],
                  if (records.isEmpty && filtering)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 24),
                      child: Text(
                        'No dispute matches these filters.',
                        textAlign: TextAlign.center,
                      ),
                    )
                  else if (records.isEmpty)
                    FacultyEmptyState(
                      icon: Icons.gavel_outlined,
                      title: resolvedTab
                          ? 'No resolved disputes yet'
                          : 'No pending disputes',
                      message:
                          'Every flagged record is reviewed. New disputes '
                          'appear here in real time after a scan syncs.',
                    )
                  else
                    for (final record in records)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: _DisputeCard(
                          record: record,
                          sessionLabel: _sessionLabel(record.sessionId),
                          reasonLabel: disputeReasonLabel(record.disputeReason),
                          reasonIcon: disputeReasonIcon(record.disputeReason),
                          onTap: () => _openDetail(record),
                        ),
                      ),
                  if (data != null)
                    ListPager(
                      page: serverPage(data),
                      onChanged: (value) =>
                          _list.apply(_list.query.copyWith(page: value)),
                    ),
                ],
              ),
            ),
    );
  }

  Future<void> _openDetail(AttendanceRecord record) async {
    final resolved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: BrandTheme.of(context).surface,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero),
      builder: (sheetContext) => SizedBox(
        height: MediaQuery.sizeOf(sheetContext).height * 0.88,
        child: _DisputeDetailSheet(
          record: record,
          sessionLabel: _sessionLabel(record.sessionId),
        ),
      ),
    );
    if (resolved == true) await _load();
  }
}

class _DisputeCard extends StatelessWidget {
  const _DisputeCard({
    required this.record,
    required this.sessionLabel,
    required this.reasonLabel,
    required this.reasonIcon,
    required this.onTap,
  });

  final AttendanceRecord record;
  final String sessionLabel;
  final String reasonLabel;
  final IconData reasonIcon;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return CampusCard(
      onTap: onTap,
      semanticLabel:
          'Dispute from ${record.studentName}: $reasonLabel. ${record.disputeResolved ? 'Resolved' : 'Pending'}',
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          NameMonogram(record.studentName),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  record.studentName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(
                    context,
                  ).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 2),
                Text(
                  sessionLabel,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                ),
                const SizedBox(height: 4),
                Row(
                  children: [
                    Icon(
                      reasonIcon,
                      size: 14,
                      color: tokens.isDark ? tokens.gold : tokens.maroon,
                    ),
                    const SizedBox(width: 4),
                    Expanded(
                      child: Text(
                        reasonLabel,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: tokens.isDark ? tokens.gold : tokens.maroon,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                ),
                if ((record.disputeDescription ?? '').trim().isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    record.disputeDescription!,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(
                      context,
                    ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 8),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              CampusStatusBadge(status: record.status, dense: true),
              const SizedBox(height: 6),
              Text(
                formatDateTimeLabel(record.timestamp),
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: tokens.muted),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _DisputeDetailSheet extends ConsumerStatefulWidget {
  const _DisputeDetailSheet({required this.record, required this.sessionLabel});

  final AttendanceRecord record;
  final String sessionLabel;

  @override
  ConsumerState<_DisputeDetailSheet> createState() =>
      _DisputeDetailSheetState();
}

class _DisputeDetailSheetState extends ConsumerState<_DisputeDetailSheet> {
  RecordTimeline? _timeline;
  List<ScanAttemptView> _attempts = const <ScanAttemptView>[];

  /// The class's latest Google Meet / Teams report, for an online class.
  MeetingReportView? _meeting;
  bool _loading = true;
  String? _error;
  String? _resolving;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadTelemetry();
      _loadMeeting();
    });
  }

  /// Best effort: a class with no meeting report shows nothing.
  Future<void> _loadMeeting() async {
    try {
      final reports = await ref
          .read(meetingAttendanceApiProvider)
          .reports(widget.record.sessionId);
      if (mounted && reports.isNotEmpty) {
        setState(() => _meeting = reports.first);
      }
    } on Object {
      return;
    }
  }

  Widget _meetingLine(BuildContext context) {
    final report = _meeting!;
    final person = report.participants
        .where((item) => item.studentId == widget.record.studentId)
        .firstOrNull;
    final name = meetingProviderLabels[report.provider] ?? 'meeting';
    String time(String? iso) => iso == null ? '?' : formatTimeOfDay(iso);
    return Padding(
      key: const ValueKey<String>('dispute-meeting-time'),
      padding: const EdgeInsets.only(bottom: 12),
      child: Text(
        person == null
            ? 'Not found in the $name meeting report. They may have joined '
                  'under another name.'
            : 'In the $name meeting ${time(person.firstJoin)}–'
                  '${time(person.lastLeave)} · ${person.minutes} min'
                  '${person.joins > 1 ? ' · joined ${person.joins} times' : ''}',
        style: Theme.of(context).textTheme.bodySmall,
      ),
    );
  }

  Future<void> _loadTelemetry() async {
    final attendance = ref.read(attendanceApiProvider);
    try {
      final results = await Future.wait<Object?>(<Future<Object?>>[
        attendance.getRecordTimeline(widget.record.id),
        attendance.getScanAttempts(sessionId: widget.record.sessionId),
      ]);
      if (!mounted) return;
      setState(() {
        _timeline = results[0] as RecordTimeline?;
        _attempts =
            (results[1] as List<ScanAttemptView>?)
                ?.where(
                  (attempt) => attempt.studentId == widget.record.studentId,
                )
                .toList(growable: false) ??
            const <ScanAttemptView>[];
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Telemetry unavailable: $error';
      });
    }
  }

  Future<void> _resolve(
    DisputeResolution resolution, {
    AttendanceStatus? newStatus,
  }) async {
    final record = widget.record;
    final label = switch (resolution) {
      DisputeResolution.accept => 'Accept — Mark as Present',
      DisputeResolution.reject => _rejectLabel(record),
      DisputeResolution.override =>
        'Override to ${attendanceStatusLabels[newStatus] ?? 'status'}',
    };
    final confirmed = await showFacultyConfirm(
      context,
      title: '$label?',
      message:
          '${record.studentName}\'s record is currently '
          '${attendanceStatusLabels[record.status] ?? record.status.wire}. '
          'The decision is audited and visible to the student.',
      confirmLabel: label,
      destructive: resolution == DisputeResolution.reject,
    );
    if (!confirmed || !mounted) return;
    setState(() => _resolving = label);
    try {
      await ref
          .read(disputesApiProvider)
          .resolveDispute(
            record.id,
            resolution: resolution,
            newStatus: newStatus,
          );
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Dispute resolved for ${record.studentName}.',
        tone: CampusToastTone.success,
      );
      Navigator.of(context).pop(true);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _resolving = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final record = widget.record;
    final recommendation = _timeline?.recommendation;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 8, 8),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      record.disputeResolved
                          ? 'Dispute archive'
                          : 'Review dispute',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      widget.sessionLabel,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(
                        context,
                      ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Close',
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(Icons.close),
              ),
            ],
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                CampusCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        record.studentName,
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        record.studentId,
                        style: Theme.of(
                          context,
                        ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                      ),
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          CampusStatusBadge(status: record.status),
                          const SizedBox(width: 8),
                          FacultyPill(
                            label: disputeReasonLabel(record.disputeReason),
                            icon: disputeReasonIcon(record.disputeReason),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        formatDateTimeLabel(record.timestamp),
                        style: Theme.of(
                          context,
                        ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                      ),
                      if ((record.disputeDescription ?? '').trim().isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: Text(record.disputeDescription!),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                if (_loading)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 24),
                    child: CampusLoading(
                      label: 'Loading telemetry.',
                      compact: true,
                    ),
                  )
                else if (_error != null)
                  Text(_error!, style: Theme.of(context).textTheme.bodySmall)
                else ...[
                  if (_meeting != null) _meetingLine(context),
                  FacultySectionTitle(title: 'Blackbox timeline'),
                  if (_timeline == null)
                    Text(
                      'No timeline available for this record.',
                      style: Theme.of(
                        context,
                      ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                    )
                  else ...[
                    if (recommendation != null)
                      CampusCard(
                        borderColor: tokens.gold,
                        child: Row(
                          children: [
                            Icon(
                              switch (recommendation.verdict) {
                                DisputeRecommendationVerdict.accept =>
                                  Icons.check_circle_outline,
                                DisputeRecommendationVerdict.review =>
                                  Icons.visibility_outlined,
                                DisputeRecommendationVerdict.reject =>
                                  Icons.cancel_outlined,
                              },
                              size: 18,
                              color: tokens.gold,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Recommendation: '
                                    '${disputeRecommendationLabels[recommendation.verdict] ?? recommendation.verdict.wire}',
                                    style: Theme.of(context).textTheme.bodySmall
                                        ?.copyWith(fontWeight: FontWeight.w700),
                                  ),
                                  Text(
                                    recommendation.rationale,
                                    style: Theme.of(context).textTheme.bodySmall
                                        ?.copyWith(color: tokens.muted),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    const SizedBox(height: 8),
                    for (final event in _timeline!.events) ...[
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          SizedBox(
                            width: 78,
                            child: Text(
                              formatDateTimeLabel(event.at),
                              style: Theme.of(context).textTheme.bodySmall
                                  ?.copyWith(color: tokens.muted, fontSize: 10),
                            ),
                          ),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  event.label,
                                  style: Theme.of(context).textTheme.bodySmall
                                      ?.copyWith(fontWeight: FontWeight.w600),
                                ),
                                if (event.detail != null)
                                  Text(
                                    _describeDetail(event.detail!),
                                    style: Theme.of(context).textTheme.bodySmall
                                        ?.copyWith(
                                          color: tokens.muted,
                                          fontSize: 11,
                                        ),
                                  ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                    ],
                  ],
                  if (_attempts.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    FacultySectionTitle(
                      title: 'Scan attempts (${_attempts.length})',
                    ),
                    for (final attempt in _attempts.take(6))
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: CampusCard(
                          padding: const EdgeInsets.all(10),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${formatDateTimeLabel(attempt.timestamp)} · '
                                '${attempt.outcome.wire.toUpperCase()}'
                                '${attempt.checkpoint == null ? '' : ' · ${attempt.checkpoint}'}',
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(fontWeight: FontWeight.w600),
                              ),
                              Text(
                                [
                                  if (attempt.distanceMeters != null)
                                    '${attempt.distanceMeters!.round()} m from centre',
                                  if (attempt.accuracyMeters != null)
                                    '±${attempt.accuracyMeters!.round()} m accuracy',
                                  if (attempt.mocked != null)
                                    attempt.mocked!
                                        ? 'MOCKED GPS'
                                        : 'GPS genuine',
                                  if (attempt.geofenceRadiusMeters != null)
                                    'radius ${attempt.geofenceRadiusMeters!.round()} m',
                                  if (attempt.denialReason != null)
                                    disputeReasonLabelForWire(
                                      attempt.denialReason,
                                    ),
                                ].join(' · '),
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(color: tokens.muted),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ],
                if (!record.disputeResolved) ...[
                  const SizedBox(height: 12),
                  CampusButton(
                    label: 'Accept — Mark as Present',
                    icon: Icons.check,
                    loading: _resolving != null,
                    onPressed: _resolving == null
                        ? () => _resolve(DisputeResolution.accept)
                        : null,
                  ),
                  const SizedBox(height: 8),
                  CampusButton(
                    label: _rejectLabel(record),
                    variant: CampusButtonVariant.destructive,
                    icon: Icons.close,
                    loading: _resolving != null,
                    onPressed: _resolving == null
                        ? () => _resolve(DisputeResolution.reject)
                        : null,
                  ),
                  const SizedBox(height: 10),
                  Text(
                    'Override to',
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.muted,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final status in disputeOverrideStatuses)
                        OutlinedButton(
                          onPressed: _resolving == null
                              ? () => _resolve(
                                  DisputeResolution.override,
                                  newStatus: status,
                                )
                              : null,
                          style: OutlinedButton.styleFrom(
                            minimumSize: const Size(0, 44),
                          ),
                          child: Text(attendanceStatusLabels[status]!),
                        ),
                    ],
                  ),
                ] else ...[
                  const SizedBox(height: 12),
                  Text(
                    'This dispute is resolved and kept in the archive.',
                    style: Theme.of(
                      context,
                    ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }

  /// Rejecting returns the record to what it was before the dispute.
  String _rejectLabel(AttendanceRecord record) {
    final restored = record.disputePreviousStatus ?? AttendanceStatus.absent;
    return 'Reject — Restore to ${attendanceStatusLabels[restored] ?? restored.wire}';
  }

  String _describeDetail(RecordTimelineEventDetail detail) {
    return [
      if (detail.distanceMeters != null)
        'distance ${detail.distanceMeters!.round()} m',
      if (detail.radiusMeters != null)
        'radius ${detail.radiusMeters!.round()} m',
      if (detail.insideGeofence != null)
        detail.insideGeofence! ? 'inside geofence' : 'outside geofence',
      if (detail.mocked != null) detail.mocked! ? 'mocked GPS' : 'GPS genuine',
      if (detail.pinVerified != null)
        detail.pinVerified! ? 'PIN verified' : 'PIN failed',
      if (detail.channel != null) 'channel ${detail.channel}',
      if (detail.receiptId != null) 'receipt ${detail.receiptId}',
    ].join(' · ');
  }
}
