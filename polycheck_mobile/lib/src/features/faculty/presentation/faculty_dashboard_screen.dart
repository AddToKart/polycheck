import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import '../data/faculty_logic.dart';
import '../data/schedule_mode.dart';
import 'widgets/faculty_shell.dart';

/// Teacher dashboard: stat cards, today's schedule, subjects, at-risk preview.
class FacultyDashboardScreen extends ConsumerStatefulWidget {
  const FacultyDashboardScreen({super.key});

  @override
  ConsumerState<FacultyDashboardScreen> createState() =>
      _FacultyDashboardScreenState();
}

class _FacultyDashboardScreenState
    extends ConsumerState<FacultyDashboardScreen> {
  bool _loading = true;
  String? _error;
  DashboardOverview? _overview;
  List<Subject> _subjects = const <Subject>[];
  List<Section> _sections = const <Section>[];
  List<CalendarEvent> _todayEvents = const <CalendarEvent>[];
  List<StudentAtRisk> _atRisk = const <StudentAtRisk>[];
  int? _pendingExcuses;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final user = ref.read(sessionProvider).user;
    if (user == null) return;
    if (mounted) setState(() => _error = null);
    final today = formatCampusDate();
    final subjectsApi = ref.read(subjectsApiProvider);
    final sectionsApi = ref.read(sectionsApiProvider);
    final dashboardApi = ref.read(dashboardApiProvider);
    final attendanceApi = ref.read(attendanceApiProvider);

    Future<T?> guarded<T>(Future<T> Function() request) async {
      try {
        return await request();
      } catch (_) {
        return null;
      }
    }

    final results = await Future.wait<Object?>(<Future<Object?>>[
      guarded(subjectsApi.getSubjects),
      guarded(sectionsApi.getSections),
      guarded(dashboardApi.getDashboardOverview),
      guarded(() => dashboardApi.getCalendarEvents(user.id, today, today)),
      guarded(() => attendanceApi.getAtRiskStudents(limit: 8)),
      // Waiting requests from every term; one row is enough for the count.
      guarded(
        () => attendanceApi.getExcusePage(
          const ListPageQuery(state: 'pending', term: 'all', pageSize: 1),
        ),
      ),
    ]);
    if (!mounted) return;
    final subjects = results[0] as List<Subject>?;
    final sections = results[1] as List<Section>?;
    final overview = results[2] as DashboardOverview?;
    final events = results[3] as List<CalendarEvent>?;
    final atRisk = results[4] as List<StudentAtRisk>?;
    setState(() {
      _subjects = subjects ?? const <Subject>[];
      _sections = (sections ?? const <Section>[])
          .where((section) => section.teacherId == user.id)
          .toList(growable: false);
      _overview = overview;
      _todayEvents = (events ?? const <CalendarEvent>[]).toList(growable: false)
        ..sort((a, b) => a.startTime.compareTo(b.startTime));
      _atRisk = sortAtRiskRows(atRisk ?? const <StudentAtRisk>[]);
      _pendingExcuses = (results[5] as FilteredPage<AttendanceRecord>?)
          ?.statusCounts['pending'];
      _loading = false;
      if (overview == null && subjects == null && sections == null) {
        _error =
            'Cannot reach the PolyCheck server. Check your connection and try '
            'again.';
      }
    });
  }

  /// Sections and their students are reached through one list: pick a section
  /// to open it, with its roster.
  Future<void> _pickSection(String title) async {
    if (_sections.isEmpty) {
      context.go('/faculty/subjects');
      return;
    }
    final subjectNames = <String, String>{
      for (final subject in _subjects) subject.id: subject.name,
    };
    final sectionId = await showCampusBottomSheet<String>(
      context,
      title: title,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          for (final section in _sections)
            _SectionChoice(
              key: ValueKey<String>('dashboard-section-${section.id}'),
              subjectName: subjectNames[section.subjectId] ?? 'Subject',
              section: section,
            ),
        ],
      ),
    );
    if (sectionId == null || !mounted) return;
    context.push('/faculty/sections/$sectionId');
  }

  /// A class already created opens its page; a planned meeting is created first.
  void _openEvent(CalendarEvent event) {
    if (event.type == CalendarEventType.session) {
      context.push('/faculty/sessions/${event.id}');
    } else {
      context.push(
        '/faculty/sessions/create'
        '?sectionId=${Uri.encodeComponent(event.sectionId)}',
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(sessionProvider);
    final user = session.user;
    final tokens = BrandTheme.of(context);
    final managed = ref.watch(scheduleAdminManagedProvider).value ?? false;

    if (_loading) {
      return const FacultyScaffold(
        title: 'Faculty dashboard',
        showDefaultActions: true,
        body: FacultyLoading(label: 'Loading your classroom.'),
      );
    }

    final counts = _overview?.counts;
    final sectionCountBySubject = <String, int>{};
    for (final section in _sections) {
      sectionCountBySubject.update(
        section.subjectId,
        (value) => value + 1,
        ifAbsent: () => 1,
      );
    }
    final atRiskPreview = _atRisk
        .where(
          (row) =>
              row.status == AttendanceStandingStatus.belowThreshold ||
              row.status == AttendanceStandingStatus.atRisk ||
              (row.status == AttendanceStandingStatus.onTrack &&
                  (row.absencesBeforeBelowThreshold ?? 99) <= 2),
        )
        .take(3)
        .toList(growable: false);

    return FacultyScaffold(
      title: 'Faculty dashboard',
      subtitle: user == null ? null : 'Welcome back, ${user.fullName}',
      body: FacultyPageBody(
        refresh: _load,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (_error != null) ...[
              CampusCard(
                borderColor: tokens.gold,
                color: tokens.isDark ? tokens.surface : null,
                child: Row(
                  children: [
                    Icon(
                      Icons.cloud_off_outlined,
                      color: tokens.gold,
                      size: 18,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _error!,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                    TextButton(onPressed: _load, child: const Text('Retry')),
                  ],
                ),
              ),
              const SizedBox(height: 12),
            ],
            if (_todayEvents.any(
              (event) => event.status != CalendarEventStatus.moved,
            )) ...[
              NowCard(
                classes: [
                  for (final event in _todayEvents)
                    if (event.status != CalendarEventStatus.moved)
                      SpotlightClass(
                        id: event.id,
                        title: event.subjectName.isEmpty
                            ? event.title
                            : event.subjectName,
                        detail: event.sectionName.isEmpty
                            ? ''
                            : 'Sec ${event.sectionName}',
                        room: event.room,
                        startTime: event.startTime,
                        endTime: event.endTime,
                        state: event.status == CalendarEventStatus.active
                            ? SpotlightState.running
                            : event.status == CalendarEventStatus.completed
                            ? SpotlightState.done
                            : SpotlightState.waiting,
                      ),
                ],
                nowMinutes: () =>
                    campusMinutesOf(ref.read(trustedClockProvider).now()),
                runningAction: 'Go to this class',
                nextAction: 'Get this class ready',
                onOpen: (item) => _openEvent(
                  _todayEvents.firstWhere((event) => event.id == item.id),
                ),
              ),
              const SizedBox(height: 16),
            ],
            FacultySectionTitle(
              title: "Today's schedule",
              trailing: TextButton(
                onPressed: () => context.go('/faculty/schedule'),
                child: const Text('Calendar'),
              ),
            ),
            if (_todayEvents.isEmpty)
              CampusCard(
                child: Row(
                  children: [
                    Icon(
                      Icons.event_busy_outlined,
                      color: tokens.muted,
                      size: 20,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'No classes scheduled for today.',
                        style: Theme.of(
                          context,
                        ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                      ),
                    ),
                  ],
                ),
              )
            else
              ..._todayEvents.map(
                (event) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: _TodayEventCard(
                    event: event,
                    onTap: () => _openEvent(event),
                  ),
                ),
              ),
            const SizedBox(height: 20),
            FacultySectionTitle(title: 'Waiting for you'),
            _WaitingRow(
              label: 'Disputes to review',
              icon: Icons.gavel_outlined,
              count: counts?.pendingDisputes,
              onTap: () => context.go('/faculty/disputes'),
            ),
            _WaitingRow(
              label: 'Excuse requests to review',
              icon: Icons.assignment_turned_in_outlined,
              count: _pendingExcuses,
              onTap: () => context.go('/faculty/excuses'),
            ),
            const SizedBox(height: 20),
            FacultySectionTitle(
              title: 'Students to check on',
              trailing: TextButton(
                onPressed: () => context.go('/faculty/at-risk'),
                child: const Text('View all'),
              ),
            ),
            if (atRiskPreview.isEmpty)
              CampusCard(
                child: Row(
                  children: [
                    Icon(Icons.verified_outlined, color: tokens.gold, size: 20),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'Everyone is on track this week.',
                        style: Theme.of(
                          context,
                        ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                      ),
                    ),
                  ],
                ),
              )
            else
              ...atRiskPreview.map(
                (row) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: _AtRiskPreviewCard(
                    row: row,
                    onTap: () => context.push(
                      '/faculty/students/${row.studentId}'
                      '?sectionId=${Uri.encodeComponent(row.sectionId)}',
                    ),
                  ),
                ),
              ),
            const SizedBox(height: 20),
            FacultyStatGrid(
              wideColumns: 3,
              children: [
                FacultyStatCard(
                  label: 'Subjects',
                  value: '${counts?.subjects ?? _subjects.length}',
                  icon: Icons.menu_book_outlined,
                  onTap: () => context.go('/faculty/subjects'),
                ),
                FacultyStatCard(
                  label: 'Sections',
                  value: '${counts?.sections ?? _sections.length}',
                  icon: Icons.groups_outlined,
                  onTap: () => unawaited(_pickSection('Your sections')),
                ),
                FacultyStatCard(
                  label: 'Students',
                  value: '${counts?.students ?? 0}',
                  icon: Icons.people_outline,
                  onTap: () => unawaited(_pickSection('Students by section')),
                ),
                FacultyStatCard(
                  label: 'Sessions today',
                  value: '${counts?.sessionsToday ?? 0}',
                  icon: Icons.event_available_outlined,
                  onTap: () => context.go('/faculty/sessions'),
                ),
                FacultyStatCard(
                  label: 'Pending disputes',
                  value: '${counts?.pendingDisputes ?? 0}',
                  icon: Icons.gavel_outlined,
                  onTap: () => context.go('/faculty/disputes'),
                ),
              ],
            ),
            const SizedBox(height: 20),
            if (_overview != null) ...[
              _AttendancePanel(days: _overview!.trends),
              const SizedBox(height: 20),
            ],
            FacultySectionTitle(
              title: 'My subjects',
              trailing: managed
                  ? null
                  : TextButton(
                      onPressed: () => context.push('/faculty/subjects/create'),
                      child: const Text('New subject'),
                    ),
            ),
            if (_subjects.isEmpty)
              CampusCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      managed ? 'No classes assigned yet' : 'No subjects yet',
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      managed
                          ? 'Your administrator has not assigned classes yet.'
                          : 'Create a subject, then add a section to start '
                                'tracking attendance.',
                      style: Theme.of(
                        context,
                      ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                    ),
                    if (!managed) ...[
                      const SizedBox(height: 10),
                      CampusButton(
                        label: 'Create subject',
                        expand: false,
                        icon: Icons.add,
                        onPressed: () =>
                            context.push('/faculty/subjects/create'),
                      ),
                    ],
                  ],
                ),
              )
            else
              ..._subjects.map(
                (subject) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: CampusCard(
                    onTap: () =>
                        context.push('/faculty/subjects/${subject.id}'),
                    child: Row(
                      children: [
                        CodeTile(subject.code),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                subject.name,
                                style: Theme.of(context).textTheme.titleSmall
                                    ?.copyWith(fontWeight: FontWeight.w600),
                              ),
                              const SizedBox(height: 2),
                              Text(
                                '${subject.code} · '
                                '${sectionCountBySubject[subject.id] ?? 0} '
                                'section(s)',
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(color: tokens.muted),
                              ),
                            ],
                          ),
                        ),
                        Icon(Icons.chevron_right, color: tokens.muted),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The rate for the period, and how each day went.
class _AttendancePanel extends StatelessWidget {
  const _AttendancePanel({required this.days});

  final List<DashboardTrendPoint> days;

  @override
  Widget build(BuildContext context) {
    final rates = [
      for (final day in days)
        DailyRate(
          date: day.date,
          present: day.present,
          late: day.late,
          absent: day.absent,
          incomplete: day.incomplete,
        ),
    ];
    var attended = 0;
    var counted = 0;
    for (final day in rates) {
      attended += day.attended;
      counted += day.counted;
    }
    return TitledPanel(
      title: 'Attendance this week',
      description: counted == 0
          ? 'No counted attendance records yet.'
          : '${(attended * 100 / counted).round()}% attended across '
                '$counted records',
      child: DailyRateBars(days: rates, label: 'Your attendance rate by day'),
    );
  }
}

/// One row of the section picker; pops the sheet with the section's id.
class _SectionChoice extends StatelessWidget {
  const _SectionChoice({
    super.key,
    required this.subjectName,
    required this.section,
  });

  final String subjectName;
  final Section section;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final students = section.studentCount;
    final course = section.course ?? '';
    return InkWell(
      onTap: () => Navigator.of(context).pop(section.id),
      child: Container(
        constraints: const BoxConstraints(minHeight: 52),
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
        ),
        padding: const EdgeInsets.symmetric(vertical: 10),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    subjectName,
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      color: tokens.onSurface,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Section ${section.section}'
                    '${course.isEmpty ? '' : ' · $course'}'
                    ' · $students ${students == 1 ? 'student' : 'students'}',
                    style: Theme.of(
                      context,
                    ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                  ),
                ],
              ),
            ),
            Icon(Icons.chevron_right, color: tokens.muted),
          ],
        ),
      ),
    );
  }
}

class _TodayEventCard extends StatelessWidget {
  const _TodayEventCard({required this.event, required this.onTap});

  final CalendarEvent event;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final active = event.status == CalendarEventStatus.active;
    final completed = event.status == CalendarEventStatus.completed;
    final moved = event.status == CalendarEventStatus.moved;
    final state = active
        ? 'In progress'
        : completed
        ? 'Ended'
        : moved
        ? 'Moved'
        : 'Not started';
    final action = active
        ? 'Open class'
        : completed
        ? 'View record'
        : 'Start class';
    return CampusCard(
      borderColor: active ? tokens.gold : null,
      color: active ? tokens.gold.withValues(alpha: 0.08) : null,
      onTap: moved ? null : onTap,
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TimeBlock(event.startTime, strong: active, faded: completed),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      event.subjectName.isEmpty
                          ? event.title
                          : event.subjectName,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      [
                        if (event.sectionName.isNotEmpty)
                          'Sec ${event.sectionName}',
                        if ((event.room ?? '').isNotEmpty) event.room!,
                      ].join(' · '),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    Text(
                      formatTimeRange(event.startTime, event.endTime),
                      style: Theme.of(
                        context,
                      ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              if (active) ...[const LiveDot(), const SizedBox(width: 8)],
              Expanded(
                child: Text(
                  state,
                  style: Theme.of(context).textTheme.labelMedium?.copyWith(
                    color: active ? tokens.onSurface : tokens.muted,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
              if (!moved)
                CampusButton(
                  label: action,
                  expand: false,
                  variant: completed
                      ? CampusButtonVariant.outline
                      : CampusButtonVariant.primary,
                  onPressed: onTap,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// One line of what is waiting for the professor.
class _WaitingRow extends StatelessWidget {
  const _WaitingRow({
    required this.label,
    required this.count,
    required this.onTap,
    required this.icon,
  });

  final String label;
  final int? count;
  final VoidCallback onTap;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: CampusCard(
        onTap: onTap,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        child: Row(
          children: [
            Container(
              width: 34,
              height: 34,
              color: (count ?? 0) > 0
                  ? tokens.gold
                  : tokens.maroon.withValues(alpha: 0.09),
              child: Icon(
                icon,
                size: 17,
                color: (count ?? 0) > 0
                    ? tokens.deepMaroon
                    : tokens.isDark
                    ? tokens.gold
                    : tokens.maroon,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                label,
                style: Theme.of(
                  context,
                ).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
              ),
            ),
            Text(
              count?.toString() ?? '—',
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            const SizedBox(width: 6),
            Icon(Icons.chevron_right, color: tokens.muted),
          ],
        ),
      ),
    );
  }
}

class _AtRiskPreviewCard extends StatelessWidget {
  const _AtRiskPreviewCard({required this.row, required this.onTap});

  final StudentAtRisk row;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final below = row.status == AttendanceStandingStatus.belowThreshold;
    return CampusCard(
      onTap: onTap,
      padding: const EdgeInsets.all(12),
      child: Row(
        children: [
          NameMonogram(row.studentName),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  row.studentName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(
                    context,
                  ).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
                ),
                Text(
                  '${row.subjectName} · Sec ${row.sectionName}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                ),
                const SizedBox(height: 6),
                Row(
                  children: [
                    Expanded(
                      child: RateMeter(
                        rate: row.attendanceRate?.toDouble() ?? 0,
                        target: row.thresholdPercent.toDouble(),
                        height: 5,
                        warn: below,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      formatRatePercent(row.attendanceRate),
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          FacultyPill(
            label: atRiskStatusLabels[row.status] ?? row.status.wire,
            background: below ? tokens.maroon : tokens.campus,
            foreground: below ? Colors.white : tokens.onSurface,
            border: below ? tokens.maroon : tokens.borderSubtle,
          ),
        ],
      ),
    );
  }
}
