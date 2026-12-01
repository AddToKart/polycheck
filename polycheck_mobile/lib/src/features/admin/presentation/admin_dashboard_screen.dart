import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/api/api_providers.dart';
import '../../../core/models/admin_monitoring.dart';
import '../../../core/models/dashboard.dart';
import '../../../core/models/room.dart';
import '../../../core/network/api_error.dart';
import '../../../core/providers/session_provider.dart';
import '../../../core/theme/brand_theme.dart';
import '../../../core/utils/audit_activity.dart';
import '../../../core/utils/calendar_utils.dart';
import '../../../core/widgets/lively.dart';
import '../../../core/widgets/page_parts.dart';
import '../../../core/widgets/paged_list.dart';
import '../../../core/utils/display_format.dart';
import '../../../core/widgets/campus_button.dart';
import '../../../core/widgets/campus_card.dart';
import '../../../core/widgets/campus_empty_state.dart';
import '../../../core/widgets/theme_mode_toggle.dart';
import '../domain/admin_access.dart';
import '../domain/server_metrics.dart';
import 'widgets/admin_common.dart';
import '../../../core/widgets/confirm_sign_out.dart';
import '../../surface/presentation/widgets/sign_out_tile.dart';

class AdminDashboardScreen extends ConsumerStatefulWidget {
  const AdminDashboardScreen({super.key});

  @override
  ConsumerState<AdminDashboardScreen> createState() =>
      _AdminDashboardScreenState();
}

class _AdminDashboardScreenState extends ConsumerState<AdminDashboardScreen> {
  AdminOverview? _overview;
  List<RoomStatusEntry>? _rooms;
  List<DailyRate>? _trend;
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _load();
    });
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    // Room status is extra: the page still works when it cannot load.
    unawaited(_loadRooms());
    unawaited(_loadTrend());
    try {
      final overview = await ref.read(dashboardApiProvider).getAdminOverview();
      if (!mounted) return;
      setState(() {
        _overview = overview;
        _loading = false;
      });
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.message;
        _loading = false;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = '$error';
        _loading = false;
      });
    }
  }

  /// The last two weeks of attendance; the page works without it.
  Future<void> _loadTrend() async {
    try {
      final range = getRecentCampusDateRange(14);
      final result = await ref
          .read(dashboardApiProvider)
          .getDashboardOverview(
            startDate: range.startDate,
            endDate: range.endDate,
          );
      if (!mounted) return;
      setState(
        () => _trend = [
          for (final day in result.trends)
            DailyRate(
              date: day.date,
              present: day.present,
              late: day.late,
              absent: day.absent,
              incomplete: day.incomplete,
            ),
        ],
      );
    } on Object catch (_) {
      if (mounted) setState(() => _trend = null);
    }
  }

  Future<void> _loadRooms() async {
    try {
      final rooms = await ref.read(roomsApiProvider).getRoomStatuses();
      if (mounted) setState(() => _rooms = rooms);
    } on Object catch (_) {
      if (mounted) setState(() => _rooms = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(sessionProvider).user;
    final access = adminAccessFor(user);

    return AdminScaffold(
      title: 'Monitoring',
      subtitle: _overview?.monitoring == null
          ? 'Classes, rooms and attendance today'
          : formatDisplayDate(_overview!.monitoring!.date),
      section: AdminSection.dashboard,
      // This is the console's home: there is nothing to go back to.
      canBack: false,
      actions: <Widget>[
        const ThemeModeToggleButton(),
        IconButton(
          key: const ValueKey('admin-sign-out'),
          tooltip: 'Sign out',
          onPressed: () => confirmSignOut(context, ref),
          icon: const Icon(Icons.logout),
        ),
        IconButton(
          tooltip: 'Refresh overview',
          onPressed: _loading ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      body: _loading
          ? const AdminLoading(label: 'Loading institution overview…')
          : _error != null
          ? AdminErrorState(message: _error!, onRetry: _load)
          : RefreshIndicator(
              color: BrandTheme.of(context).maroon,
              onRefresh: _load,
              child: _DashboardBody(
                overview: _overview,
                rooms: _rooms,
                trend: _trend,
                access: access,
              ),
            ),
    );
  }
}

class _DashboardBody extends StatelessWidget {
  const _DashboardBody({
    required this.overview,
    required this.rooms,
    required this.trend,
    required this.access,
  });

  final AdminOverview? overview;
  final List<RoomStatusEntry>? rooms;
  final List<DailyRate>? trend;
  final AdminAccess access;

  static const List<(String, String)> _attendanceRows = [
    ('present', 'Present'),
    ('late', 'Late'),
    ('incomplete', 'Incomplete'),
    ('absent', 'Absent'),
    ('excused', 'Excused'),
    ('pending', 'Not yet marked'),
    ('disputed', 'Disputed'),
  ];

  /// What is happening today: classes, attendance, rooms and what is waiting.
  List<Widget> _monitoring(BuildContext context, AdminOverview data) {
    final today = data.monitoring;
    final roomList = rooms;
    int roomCount(RoomLiveStatus status) =>
        roomList?.where((room) => room.status == status).length ?? 0;
    final waiting =
        data.counts.pendingDisputes +
        (today?.pendingExcuses ?? 0) +
        (today?.subjectsAwaitingApproval ?? 0);
    final rate = today?.attendanceRate;
    return <Widget>[
      SummaryTiles(
        figures: [
          SummaryFigure(
            'Attendance today',
            rate == null ? '—' : '$rate%',
            caption: rate == null
                ? 'No decided marks yet'
                : 'Present and late out of today’s marks',
            icon: Icons.percent,
            hero: true,
          ),
          SummaryFigure(
            'Classes running now',
            '${data.counts.activeSessions}',
            icon: Icons.play_circle_outline,
          ),
          SummaryFigure(
            'Classes today',
            today == null ? '—' : '${today.classesToday}',
            caption: today == null
                ? null
                : '${today.classesHeldToday} started or ended',
            icon: Icons.event_available_outlined,
          ),
          SummaryFigure(
            'Rooms in use',
            roomList == null
                ? '—'
                : '${roomCount(RoomLiveStatus.occupied)} of '
                      '${roomList.length - roomCount(RoomLiveStatus.inactive)}',
            icon: Icons.meeting_room_outlined,
          ),
          SummaryFigure(
            'Waiting for review',
            '$waiting',
            icon: Icons.inbox_outlined,
          ),
        ],
      ),
      if (access.canOpen(AdminSection.reports)) ...<Widget>[
        const SizedBox(height: 8),
        CampusButton(
          label: 'Attendance reports',
          icon: Icons.bar_chart_outlined,
          onPressed: () => context.go(AdminSection.reports.route),
        ),
      ],
      const SizedBox(height: 18),
      _TodayClasses(
        classes: today?.todayClasses ?? today?.liveClasses ?? const [],
      ),
      if (trend != null) ...<Widget>[
        const SizedBox(height: 14),
        TitledPanel(
          title: 'Attendance rate, last 14 days',
          description: 'Present and late out of every decided mark.',
          child: DailyRateBars(
            days: trend!,
            label: 'Attendance rate for each of the last 14 days',
          ),
        ),
      ],
      if (today != null) ...<Widget>[
        const SizedBox(height: 18),
        const AdminSectionLabel('Attendance today'),
        const SizedBox(height: 8),
        CampusCard(
          child: Column(
            children: [
              for (final (key, label) in _attendanceRows)
                _FigureRow(
                  label: label,
                  value: '${today.attendanceToday[key] ?? 0}',
                ),
            ],
          ),
        ),
      ],
      if (roomList != null) ...<Widget>[
        const SizedBox(height: 18),
        const AdminSectionLabel('Rooms right now'),
        const SizedBox(height: 8),
        CampusCard(
          child: Column(
            children: [
              for (final status in RoomLiveStatus.values)
                _FigureRow(
                  label: status.label,
                  value: '${roomCount(status)}',
                  onTap: access.canOpen(AdminSection.rooms)
                      ? () => context.go(AdminSection.rooms.route)
                      : null,
                ),
            ],
          ),
        ),
      ],
      const SizedBox(height: 18),
      const AdminSectionLabel('Waiting for review'),
      const SizedBox(height: 8),
      CampusCard(
        child: Column(
          children: [
            _FigureRow(
              label: 'Disputes (professors review these)',
              value: '${data.counts.pendingDisputes}',
            ),
            if (today != null) ...[
              _FigureRow(
                label: 'Excuse requests (professors review these)',
                value: '${today.pendingExcuses}',
              ),
              _FigureRow(
                label: 'Subjects to approve',
                value: '${today.subjectsAwaitingApproval}',
                onTap: access.canOpen(AdminSection.subjects)
                    ? () => context.go(AdminSection.subjects.route)
                    : null,
              ),
            ],
          ],
        ),
      ),
      const SizedBox(height: 18),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final data = overview;
    if (data == null) {
      return const CampusEmptyState(
        icon: Icons.dashboard_outlined,
        title: 'No overview available',
        message: 'Pull down to retry.',
      );
    }
    final counts = data.counts;
    final health = data.health;

    return ListView(
      key: const ValueKey<String>('admin-home'),
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.all(16),
      children: <Widget>[
        Text(
          data.scope == AdminScopeKind.department
              ? 'Department scope: ${data.department ?? 'your department'}'
              : 'Institution scope',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
        ),
        const SizedBox(height: 8),
        ..._monitoring(context, data),
        const AdminSectionLabel('Accounts'),
        const SizedBox(height: 8),
        AdminStatGrid(
          children: <Widget>[
            AdminStatTile(
              label: 'Active faculty',
              value: '${counts.activeFaculty}',
              caption: '${counts.disabledFaculty} disabled',
              icon: Icons.school_outlined,
            ),
            AdminStatTile(
              label: 'Active students',
              value: '${counts.activeStudents}',
              caption: '${counts.disabledStudents} disabled',
              icon: Icons.groups_outlined,
            ),
          ],
        ),
        const SizedBox(height: 18),
        const AdminSectionLabel('Infrastructure health'),
        const SizedBox(height: 8),
        CampusCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Icon(
                    health.status == AdminOverviewHealthStatus.ok
                        ? Icons.check_circle_outline
                        : Icons.error_outline,
                    color: health.status == AdminOverviewHealthStatus.ok
                        ? tokens.maroon
                        : tokens.deepMaroon,
                    size: 20,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      health.status == AdminOverviewHealthStatus.ok
                          ? 'All core services responding'
                          : 'A core service is unavailable',
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: <Widget>[
                  AdminStatusChip(label: 'Database', active: health.database),
                  AdminStatusChip(label: 'Redis', active: health.redis),
                  AdminStatusChip(
                    label: 'API',
                    active: health.status == AdminOverviewHealthStatus.ok,
                  ),
                ],
              ),
              const SizedBox(height: 10),
              Text(
                'Snapshot ${formatDateTimeLabel(health.timestamp)}',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: tokens.muted),
              ),
              if (access.canOpen(AdminSection.serverStatus)) ...<Widget>[
                const SizedBox(height: 12),
                OutlinedButton.icon(
                  onPressed: () => context.go(AdminSection.serverStatus.route),
                  icon: const Icon(Icons.monitor_heart_outlined, size: 18),
                  label: const Text('Open live server status'),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 18),
        const AdminSectionLabel('Consoles'),
        const SizedBox(height: 8),
        _ConsoleGrid(access: access),
        const SizedBox(height: 18),
        const AdminSectionLabel('Recent audit activity'),
        const SizedBox(height: 8),
        if (data.recentActivity.isEmpty)
          const CampusEmptyState(
            icon: Icons.history,
            title: 'No audited changes yet',
            message: 'Administrative actions will appear here.',
          )
        else
          ...data.recentActivity
              .take(5)
              .map(
                (entry) => Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: CampusCard(
                    padding: const EdgeInsets.all(12),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Icon(
                          entry.outcome.name == 'failed'
                              ? Icons.error_outline
                              : Icons.check_circle_outline,
                          size: 18,
                          color: entry.outcome.name == 'failed'
                              ? tokens.maroon
                              : tokens.muted,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                entry.summary ??
                                    describeAuditAction(entry.action),
                                style: Theme.of(context).textTheme.bodyMedium
                                    ?.copyWith(fontWeight: FontWeight.w600),
                              ),
                              Text(
                                entry.actorName.isEmpty
                                    ? 'Unknown account'
                                    : entry.actorName,
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                              if (entry.context != null)
                                Text(
                                  entry.context!,
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              if (entry.flag != null)
                                Text(
                                  entry.flag!,
                                  style: Theme.of(context).textTheme.bodySmall
                                      ?.copyWith(
                                        color: entry.severity == 'critical'
                                            ? const Color(0xFFB91C1C)
                                            : tokens.onSurface,
                                        fontWeight: FontWeight.w700,
                                      ),
                                ),
                              Text(
                                formatDateTimeLabel(entry.createdAt),
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(color: tokens.muted),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
        const SizedBox(height: 16),
        const ProfileSignOutTile(),
      ],
    );
  }
}

class _FigureRow extends StatelessWidget {
  const _FigureRow({required this.label, required this.value, this.onTap});

  final String label;
  final String value;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 8),
        child: Row(
          children: [
            Expanded(
              child: Text(label, style: Theme.of(context).textTheme.bodyMedium),
            ),
            Text(
              value,
              style: Theme.of(
                context,
              ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
            ),
            if (onTap != null) ...[
              const SizedBox(width: 4),
              Icon(Icons.chevron_right, size: 18, color: tokens.muted),
            ],
          ],
        ),
      ),
    );
  }
}

/// Today's classes, whatever their state, with the ones running first.
class _TodayClasses extends StatefulWidget {
  const _TodayClasses({required this.classes});

  final List<AdminLiveClass> classes;

  @override
  State<_TodayClasses> createState() => _TodayClassesState();
}

class _TodayClassesState extends State<_TodayClasses> {
  static const int _shownAtFirst = 5;

  String _state = '';
  bool _all = false;

  @override
  Widget build(BuildContext context) {
    List<AdminLiveClass> inState(String state) => [
      for (final item in widget.classes)
        if (state.isEmpty || item.state == state) item,
    ];
    final listed = inState(_state);
    final visible = _all ? listed : listed.take(_shownAtFirst).toList();
    return TitledPanel(
      title: 'Today’s classes',
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          StatusTabs(
            value: _state,
            onChanged: (value) => setState(() {
              _state = value;
              _all = false;
            }),
            tabs: [
              StatusTab('', 'All', widget.classes.length),
              StatusTab('running', 'In progress', inState('running').length),
              StatusTab(
                'not_started',
                'Not started',
                inState('not_started').length,
              ),
              StatusTab('ended', 'Ended', inState('ended').length),
            ],
          ),
          if (listed.isEmpty)
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text(
                _state == 'running'
                    ? 'No class is running right now.'
                    : 'No classes to show here.',
                textAlign: TextAlign.center,
              ),
            )
          else
            for (final item in visible)
              Padding(
                padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                child: _LiveClassCard(
                  live: item,
                  onTap: () =>
                      context.push('/admin/sections/${item.sectionId}'),
                ),
              ),
          if (listed.length > _shownAtFirst)
            TextButton(
              onPressed: () => setState(() => _all = !_all),
              child: Text(
                _all ? 'Show fewer' : 'Show all ${listed.length} classes',
              ),
            ),
          const SizedBox(height: 8),
        ],
      ),
    );
  }
}

class _LiveClassCard extends StatelessWidget {
  const _LiveClassCard({required this.live, required this.onTap});

  final AdminLiveClass live;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final muted = Theme.of(
      context,
    ).textTheme.bodySmall?.copyWith(color: tokens.muted);
    final notStarted = live.state == 'not_started';
    final ended = live.state == 'ended';
    final running = !notStarted && !ended;
    return CampusCard(
      onTap: onTap,
      padding: const EdgeInsets.all(12),
      borderColor: running ? tokens.gold : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              TimeBlock(live.startTime, strong: running, faded: ended),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      live.subjectName,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      [
                        'Sec ${live.sectionName}',
                        if ((live.course ?? '').isNotEmpty) live.course!,
                        live.teacherName,
                      ].join(' · '),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    if (live.otherDate != null)
                      Text(
                        'Dated ${formatDisplayDate(live.otherDate!)}',
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    Text(
                      '${formatTimeRange(live.startTime, live.endTime)} · '
                      '${live.online ? 'Online' : (live.room ?? 'No room recorded')}',
                      style: muted,
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              if (running) ...[const LiveDot(), const SizedBox(width: 8)],
              Expanded(
                child: Text(
                  switch (live.state) {
                    'not_started' => 'Not started',
                    'ended' =>
                      'Ended · ${live.checkedIn} of ${live.classSize} checked in',
                    _ => '${live.checkedIn} of ${live.classSize} checked in',
                  },
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700),
                ),
              ),
            ],
          ),
          if (!notStarted) ...[
            const SizedBox(height: 6),
            RateMeter(
              rate: live.classSize > 0
                  ? live.checkedIn * 100 / live.classSize
                  : 0,
              height: 5,
            ),
          ],
        ],
      ),
    );
  }
}

class _ConsoleGrid extends StatelessWidget {
  const _ConsoleGrid({required this.access});

  final AdminAccess access;

  @override
  Widget build(BuildContext context) {
    final sections = <AdminSection>[
      AdminSection.reports,
      AdminSection.users,
      AdminSection.settings,
      AdminSection.auditLogs,
      AdminSection.serverStatus,
      AdminSection.systemReports,
      AdminSection.search,
    ].where(access.canOpen).toList(growable: false);

    if (sections.isEmpty) {
      return const CampusEmptyState(
        icon: Icons.lock_outline,
        title: 'No additional consoles',
      );
    }

    return LayoutBuilder(
      builder: (context, constraints) {
        final columns = constraints.maxWidth < 420 ? 1 : 2;
        final spacing = 10.0;
        final width =
            (constraints.maxWidth - spacing * (columns - 1)) / columns;
        return Wrap(
          spacing: spacing,
          runSpacing: spacing,
          children: <Widget>[
            for (final section in sections)
              SizedBox(
                width: width,
                child: CampusCard(
                  onTap: () => context.go(section.route),
                  child: Row(
                    children: <Widget>[
                      Icon(
                        adminSectionIcon(section),
                        color: BrandTheme.of(context).maroon,
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          section.label,
                          style: Theme.of(context).textTheme.titleSmall
                              ?.copyWith(fontWeight: FontWeight.w600),
                        ),
                      ),
                      const Icon(Icons.chevron_right, size: 18),
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    );
  }
}
