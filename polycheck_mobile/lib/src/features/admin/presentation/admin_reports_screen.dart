import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import '../../faculty/presentation/widgets/faculty_shell.dart'
    show shareCsvText;
import '../domain/admin_access.dart';
import 'widgets/admin_common.dart';

const int _pageSize = 15;

/// More days than this are shown a week at a time, so each bar stays readable.
const int _daysBeforeWeeks = 45;

String _mondayOf(String date) {
  final day = DateTime.parse('${date}T00:00:00Z');
  return day
      .subtract(Duration(days: day.weekday - 1))
      .toIso8601String()
      .substring(0, 10);
}

/// The chart's bars: one per class day, or one per week for a long period.
List<DailyRate> reportBars(List<ReportDay> days) {
  final weekly = days.length > _daysBeforeWeeks;
  final bars = <String, List<int>>{};
  for (final day in days) {
    final key = weekly ? _mondayOf(day.date) : day.date;
    final sums = bars.putIfAbsent(key, () => [0, 0, 0, 0]);
    sums[0] += day.present;
    sums[1] += day.late;
    sums[2] += day.absent;
    sums[3] += day.incomplete;
  }
  return [
    for (final entry in bars.entries)
      DailyRate(
        date: entry.key,
        present: entry.value[0],
        late: entry.value[1],
        absent: entry.value[2],
        incomplete: entry.value[3],
      ),
  ];
}

/// The lines of a breakdown after searching, narrowing and sorting.
List<ReportGroupRow> shownGroups(
  List<ReportGroupRow> rows, {
  String search = '',
  String show = '',
  String sort = '',
}) {
  final wanted = search.trim().toLowerCase();
  final matching = [
    for (final row in rows)
      if ((wanted.isEmpty ||
              '${row.label} ${row.detail ?? ''}'.toLowerCase().contains(
                wanted,
              )) &&
          (show != 'below' || row.belowRequired) &&
          (show != 'no_class' || row.classesHeld == 0))
        row,
  ];
  int byName(ReportGroupRow a, ReportGroupRow b) => a.label.compareTo(b.label);
  matching.sort((a, b) {
    final first = switch (sort) {
      'most_absences' => b.absent.compareTo(a.absent),
      'fewest_classes' => a.classesHeld.compareTo(b.classesHeld),
      'name' => 0,
      // Lowest rate first; nothing counted goes last.
      _ => (a.attendanceRate ?? 101).compareTo(b.attendanceRate ?? 101),
    };
    return first != 0 ? first : byName(a, b);
  });
  return matching;
}

/// Everything the institution's classes have recorded, with the same filters and views as the
/// website's Attendance Reports.
class AdminReportsScreen extends ConsumerStatefulWidget {
  const AdminReportsScreen({super.key});

  @override
  ConsumerState<AdminReportsScreen> createState() => _AdminReportsScreenState();
}

class _AdminReportsScreenState extends ConsumerState<AdminReportsScreen> {
  // Filters. An empty term means the current one.
  String _term = '';
  String _from = '';
  String _to = '';
  String _course = '';
  String _professorId = '';
  String _subjectId = '';
  String _sectionId = '';
  String _mode = '';

  // The view on screen and how its list is narrowed.
  String _view = '';
  String _search = '';
  String _sort = '';
  String _show = '';
  int _page = 1;

  TermList _terms = const TermList();
  List<Section> _sections = const <Section>[];
  List<Subject> _subjects = const <Subject>[];

  ReportOverview? _overview;
  ReportRows<ReportClassRow>? _meetings;
  ReportRows<ReportStudentRow>? _students;
  String? _error;
  bool _loading = true;
  bool _listBusy = false;
  bool _exporting = false;
  int _request = 0;
  int _listRequest = 0;
  Timer? _typing;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(_loadChoices());
      unawaited(_load());
    });
  }

  @override
  void dispose() {
    _typing?.cancel();
    super.dispose();
  }

  AttendanceReportFilters get _filters => AttendanceReportFilters(
    // A chosen section is shown whatever its term.
    term: _term.isNotEmpty ? _term : (_sectionId.isEmpty ? 'current' : 'all'),
    startDate: _from,
    endDate: _to,
    course: _course,
    teacherId: _professorId,
    subjectId: _subjectId,
    sectionId: _sectionId,
    mode: _mode,
  );

  /// The choices behind the filters; the report works without them.
  Future<void> _loadChoices() async {
    Future<void> quietly(Future<void> Function() read) async {
      try {
        await read();
      } on Object catch (_) {}
    }

    await Future.wait([
      quietly(() async {
        final terms = await ref.read(sectionsApiProvider).getTerms();
        if (mounted) setState(() => _terms = terms);
      }),
      quietly(() async {
        final sections = await ref.read(sectionsApiProvider).getSections();
        if (mounted) setState(() => _sections = sections);
      }),
      quietly(() async {
        final subjects = await ref.read(subjectsApiProvider).getSubjects();
        if (mounted) setState(() => _subjects = subjects);
      }),
    ]);
  }

  Future<void> _load() async {
    final request = ++_request;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final overview = await ref
          .read(attendanceApiProvider)
          .getReportOverview(_filters);
      if (!mounted || request != _request) return;
      setState(() {
        _overview = overview;
        _loading = false;
      });
      await _loadList();
    } on Object catch (error) {
      if (!mounted || request != _request) return;
      setState(() {
        _error = error is ApiRequestError ? error.message : '$error';
        _loading = false;
      });
    }
  }

  /// Class meetings and students come a page at a time from the server.
  Future<void> _loadList() async {
    if (_view != 'classes' && _view != 'students') return;
    final request = ++_listRequest;
    final view = _view;
    setState(() => _listBusy = true);
    try {
      final api = ref.read(attendanceApiProvider);
      if (view == 'classes') {
        final meetings = await api.getReportClasses(
          _filters,
          search: _search,
          sort: _sort.isEmpty ? 'newest' : _sort,
          state: _show,
          page: _page,
          pageSize: _pageSize,
        );
        if (!mounted || request != _listRequest) return;
        setState(() => _meetings = meetings);
      } else {
        final students = await api.getReportStudents(
          _filters,
          search: _search,
          sort: _sort.isEmpty ? 'lowest_rate' : _sort,
          belowOnly: _show == 'below',
          page: _page,
          pageSize: _pageSize,
        );
        if (!mounted || request != _listRequest) return;
        setState(() => _students = students);
      }
    } on Object catch (error) {
      if (!mounted || request != _listRequest) return;
      CampusToast.showIn(
        context,
        error is ApiRequestError ? error.message : '$error',
        tone: CampusToastTone.error,
      );
    }
    if (mounted && request == _listRequest) setState(() => _listBusy = false);
  }

  /// A changed filter asks for the whole report again.
  void _filter(VoidCallback change) {
    setState(() {
      change();
      _page = 1;
      _meetings = null;
      _students = null;
    });
    unawaited(_load());
  }

  void _open(String view, {String show = ''}) {
    setState(() {
      _view = view;
      _show = show;
      _sort = '';
      _search = '';
      _page = 1;
    });
    unawaited(_loadList());
  }

  void _onSearch(String value) {
    setState(() {
      _search = value;
      _page = 1;
      // The overview has no list, so searching it looks through the sections.
      if (_view.isEmpty && value.isNotEmpty) _view = 'sections';
    });
    _typing?.cancel();
    _typing = Timer(const Duration(milliseconds: 300), () {
      if (mounted) unawaited(_loadList());
    });
  }

  Future<void> _export() async {
    if (_exporting) return;
    setState(() => _exporting = true);
    try {
      final csv = await ref
          .read(dashboardApiProvider)
          .exportAttendanceCsv(_filters);
      if (mounted) {
        await shareCsvText(context, csv, 'polycheck-attendance-report.csv');
      }
    } on ApiRequestError catch (error) {
      if (mounted) {
        CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
      }
    }
    if (mounted) setState(() => _exporting = false);
  }

  List<ListFilter> _filterChoices() {
    final professors = <String, String>{
      for (final section in _sections)
        if (section.teacherName.isNotEmpty)
          section.teacherId: section.teacherName,
    };
    ListFilter pick(
      String id,
      String label,
      String all,
      String value,
      Map<String, String> options,
      void Function(String) set,
    ) => ListFilter(
      id: id,
      label: label,
      allLabel: all,
      value: value,
      options: [
        for (final entry in options.entries) ListOption(entry.key, entry.value),
      ],
      onChanged: (next) => _filter(() => set(next)),
    );
    return [
      termFilter(
        terms: _terms.terms,
        currentTermKey: _terms.currentTermKey,
        value: _term,
        startsOnCurrent: true,
        onChanged: (value) => _filter(() {
          _term = value;
          _sectionId = '';
        }),
      ),
      dateFilter(
        context,
        from: _from,
        to: _to,
        onChanged: (from, to) => _filter(() {
          _from = from;
          _to = to;
        }),
      ),
      pick('course', 'Course', 'All courses', _course, {
        for (final course in campusCourses) course.code: course.code,
      }, (value) => _course = value),
      pick(
        'professor',
        'Professor',
        'All professors',
        _professorId,
        professors,
        (value) => _professorId = value,
      ),
      pick('subject', 'Subject', 'All subjects', _subjectId, {
        for (final subject in _subjects)
          subject.id: '${subject.name} (${subject.code})',
      }, (value) => _subjectId = value),
      pick('section', 'Section', 'All sections', _sectionId, {
        for (final section in _sections)
          if ((_course.isEmpty || section.course == _course) &&
              (_subjectId.isEmpty || section.subjectId == _subjectId))
            section.id: formatSectionHeading(
              section: section.section,
              course: section.course,
            ),
      }, (value) => _sectionId = value),
      pick('mode', 'Class type', 'Face to face and online', _mode, const {
        'in_person': 'Face to face',
        'online': 'Online',
      }, (value) => _mode = value),
      ..._viewChoices(),
    ];
  }

  /// "Show" narrows only the list on screen.
  List<ListFilter> _viewChoices() {
    final options = switch (_view) {
      'sections' || 'professors' || 'courses' || 'subjects' => const [
        ListOption('below', 'Below the required rate'),
        ListOption('no_class', 'No class held'),
      ],
      'classes' => const [
        ListOption('running', 'In progress'),
        ListOption('ended', 'Ended'),
        ListOption('not_started', 'Not started'),
      ],
      'students' => const [ListOption('below', 'Below the required rate')],
      _ => const <ListOption>[],
    };
    if (options.isEmpty) return const <ListFilter>[];
    return [
      ListFilter(
        id: 'show',
        label: 'Show',
        allLabel: 'Everything',
        value: _show,
        options: options,
        onChanged: (value) {
          setState(() {
            _show = value;
            _page = 1;
          });
          unawaited(_loadList());
        },
      ),
    ];
  }

  List<ListOption> get _sortOptions => switch (_view) {
    'classes' => const [
      ListOption('', 'Newest first'),
      ListOption('oldest', 'Oldest first'),
      ListOption('lowest_rate', 'Lowest rate first'),
    ],
    'students' => const [
      ListOption('', 'Lowest rate first'),
      ListOption('most_absences', 'Most absences first'),
      ListOption('most_late', 'Most late marks first'),
      ListOption('name', 'Name'),
    ],
    'sections' || 'professors' || 'courses' || 'subjects' => const [
      ListOption('', 'Lowest rate first'),
      ListOption('most_absences', 'Most absences first'),
      ListOption('fewest_classes', 'Fewest classes first'),
      ListOption('name', 'Name'),
    ],
    _ => const <ListOption>[],
  };

  @override
  Widget build(BuildContext context) {
    final overview = _overview;
    return AdminScaffold(
      title: 'Attendance reports',
      subtitle: 'Every class the institution has recorded',
      section: AdminSection.reports,
      actions: <Widget>[
        IconButton(
          tooltip: 'Export every mark',
          onPressed: _exporting ? null : _export,
          icon: const Icon(Icons.download_outlined),
        ),
        IconButton(
          tooltip: 'Refresh report',
          onPressed: _loading ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: <Widget>[
          ListControls(
            // A new view starts with an empty search box.
            key: ValueKey<String>('report-controls-$_view'),
            query: _search,
            searchHint: switch (_view) {
              'classes' => 'Subject, section, professor or room',
              'students' => 'Name, student number or program',
              _ => 'Search the list',
            },
            onQueryChanged: _onSearch,
            filters: _filterChoices,
            sort: _sort,
            sortOptions: _sortOptions,
            onSortChanged: (value) {
              setState(() {
                _sort = value;
                _page = 1;
              });
              unawaited(_loadList());
            },
            onClear: () => _filter(() {
              _term = '';
              _from = '';
              _to = '';
              _course = '';
              _professorId = '';
              _subjectId = '';
              _sectionId = '';
              _mode = '';
              _search = '';
              _sort = '';
              _show = '';
            }),
          ),
          const SizedBox(height: 10),
          if (_loading && overview == null)
            const AdminLoading(label: 'Loading the report…')
          else if (_error != null)
            AdminErrorState(message: _error!, onRetry: _load)
          else if (overview != null) ...<Widget>[
            SummaryTiles(figures: _figures(overview)),
            const SizedBox(height: 12),
            StatusTabs(
              value: _view,
              onChanged: _open,
              tabs: [
                const StatusTab('', 'Overview'),
                StatusTab('sections', 'Sections', overview.bySection.length),
                StatusTab(
                  'professors',
                  'Professors',
                  overview.byProfessor.length,
                ),
                StatusTab('courses', 'Courses', overview.byCourse.length),
                StatusTab('subjects', 'Subjects', overview.bySubject.length),
                StatusTab(
                  'classes',
                  'Class meetings',
                  overview.totals.classesHeld +
                      overview.totals.classesNotStarted,
                ),
                StatusTab('students', 'Students', overview.totals.students),
              ],
            ),
            const SizedBox(height: 12),
            ...switch (_view) {
              'sections' => _groups(overview.bySection, 'section'),
              'professors' => _groups(overview.byProfessor, 'professor'),
              'courses' => _groups(overview.byCourse, 'course'),
              'subjects' => _groups(overview.bySubject, 'subject'),
              'classes' => _meetingList(overview.thresholdPercent),
              'students' => _studentList(),
              _ => _overviewParts(overview),
            },
          ],
        ],
      ),
    );
  }

  List<SummaryFigure> _figures(ReportOverview overview) {
    final totals = overview.totals;
    final required = overview.thresholdPercent;
    return [
      SummaryFigure(
        'Attendance rate',
        ratePercent(totals.attendanceRate),
        caption:
            '${totals.attended} of ${totals.counted} counted marks · '
            'required $required%',
        icon: Icons.percent,
        hero: true,
      ),
      SummaryFigure(
        'Classes held',
        '${totals.classesHeld}',
        caption:
            '${totals.classesHeldOnline} online · '
            '${totals.classesNotStarted} not started',
      ),
      SummaryFigure(
        'Students',
        '${totals.students}',
        caption: '${totals.studentsBelowRequired} below $required%',
      ),
      SummaryFigure(
        'Sections',
        '${totals.sections}',
        caption:
            '${totals.sectionsBelowRequired} below · '
            '${totals.sectionsWithoutClasses} with no class',
      ),
      SummaryFigure(
        'Marks waiting',
        '${totals.pending + totals.disputed}',
        caption: '${totals.pending} pending · ${totals.disputed} disputed',
      ),
    ];
  }

  List<Widget> _overviewParts(ReportOverview overview) {
    final totals = overview.totals;
    final required = overview.thresholdPercent;
    final below = shownGroups(overview.bySection, show: 'below');
    final idle = shownGroups(overview.bySection, show: 'no_class');
    final marks = <(String, int)>[
      ('Present', totals.present),
      ('Late', totals.late),
      ('Incomplete', totals.incomplete),
      ('Absent', totals.absent),
      ('Excused', totals.excused),
      ('Pending', totals.pending),
      ('Disputed', totals.disputed),
    ];
    Widget shortList(List<ReportGroupRow> rows, String empty, String show) {
      if (rows.isEmpty) {
        return Padding(padding: const EdgeInsets.all(12), child: Text(empty));
      }
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final row in rows.take(4))
            ListTile(
              dense: true,
              title: Text(row.label),
              subtitle: row.detail == null ? null : Text(row.detail!),
              trailing: Text(
                row.classesHeld == 0
                    ? 'No class'
                    : ratePercent(row.attendanceRate),
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          TextButton(
            onPressed: () => _open('sections', show: show),
            child: Text('See all ${rows.length}'),
          ),
        ],
      );
    }

    return [
      TitledPanel(
        title: overview.days.length > _daysBeforeWeeks
            ? 'Attendance rate by week'
            : 'Attendance rate by class day',
        description: 'The required rate is $required%.',
        child: DailyRateBars(
          target: required,
          days: reportBars(overview.days),
          label: 'Attendance rate over the report period',
        ),
      ),
      const SizedBox(height: 12),
      TitledPanel(
        title: 'What was recorded',
        description:
            '${totals.totalMarks} marks · ${totals.counted} counted in the rate',
        child: Column(
          children: [
            for (final (label, value) in marks)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 3),
                child: Row(
                  children: [
                    SizedBox(width: 86, child: Text(label)),
                    Expanded(
                      child: LinearProgressIndicator(
                        value: totals.totalMarks == 0
                            ? 0
                            : value / totals.totalMarks,
                        minHeight: 8,
                        borderRadius: BorderRadius.zero,
                        backgroundColor: BrandTheme.of(context).borderSubtle,
                      ),
                    ),
                    SizedBox(
                      width: 52,
                      child: Text(
                        '$value',
                        textAlign: TextAlign.right,
                        style: const TextStyle(fontWeight: FontWeight.w700),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      TitledPanel(
        title: 'Sections below $required%',
        padding: EdgeInsets.zero,
        child: shortList(
          below,
          'Every section with counted marks meets the required rate.',
          'below',
        ),
      ),
      const SizedBox(height: 12),
      TitledPanel(
        title: 'Sections with no class held',
        padding: EdgeInsets.zero,
        child: shortList(
          idle,
          'Every section here has held at least one class.',
          'no_class',
        ),
      ),
      const SizedBox(height: 12),
      TitledPanel(
        title: 'Students to follow up',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              '${totals.studentsBelowRequired} of ${totals.students} students '
              'are below $required%.',
            ),
            if (totals.studentsBelowRequired > 0)
              TextButton(
                onPressed: () => _open('students', show: 'below'),
                child: const Text('See who they are'),
              ),
          ],
        ),
      ),
    ];
  }

  List<Widget> _groups(List<ReportGroupRow> rows, String kind) {
    final matching = shownGroups(
      rows,
      search: _search,
      show: _show,
      sort: _sort,
    );
    final page = ListPage<ReportGroupRow>(matching, _page, size: _pageSize);
    if (matching.isEmpty) {
      return const [
        CampusEmptyState(
          icon: Icons.filter_alt_off_outlined,
          title: 'Nothing matches these filters',
        ),
      ];
    }
    return [
      for (final row in page.items)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _ReportCard(
            title: row.label,
            subtitle: row.detail,
            line:
                '${row.classesHeld == 0 ? 'No class held' : '${row.classesHeld} classes'}'
                ' · ${row.present} present · ${row.late} late · '
                '${row.absent} absent',
            rate: row.attendanceRate,
            below: row.belowRequired,
            // Narrows the whole report to this line and shows its class meetings.
            onTap: row.key.isEmpty
                ? null
                : () {
                    _view = 'classes';
                    _show = '';
                    _sort = '';
                    _search = '';
                    _filter(() {
                      if (kind == 'section') _sectionId = row.key;
                      if (kind == 'professor') _professorId = row.key;
                      if (kind == 'course') _course = row.key;
                      if (kind == 'subject') _subjectId = row.key;
                    });
                  },
          ),
        ),
      ListPager(page: page, onChanged: (next) => setState(() => _page = next)),
    ];
  }

  Widget _serverPager<T>(ReportRows<T> rows) => ListPager(
    page: ListPage<T>.server(
      rows.items,
      page: rows.page,
      size: rows.pageSize,
      total: rows.total,
      pages: rows.totalPages,
    ),
    onChanged: (next) {
      setState(() => _page = next);
      unawaited(_loadList());
    },
  );

  List<Widget> _meetingList(int threshold) {
    final rows = _meetings;
    if (rows == null || _listBusy && rows.items.isEmpty) {
      return const [AdminLoading(label: 'Loading class meetings…')];
    }
    if (rows.items.isEmpty) {
      return const [
        CampusEmptyState(
          icon: Icons.event_busy_outlined,
          title: 'No class meetings match these filters',
        ),
      ];
    }
    return [
      for (final item in rows.items)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _ReportCard(
            title: item.subjectName,
            subtitle: [
              'Sec ${item.sectionName}',
              if ((item.course ?? '').isNotEmpty) item.course!,
              item.professorName,
            ].join(' · '),
            line:
                '${formatDisplayDate(item.date)} · '
                '${formatTimeRange(item.startTime, item.endTime)} · '
                '${item.online ? 'Online' : (item.room ?? 'No room recorded')}\n'
                '${switch (item.state) {
                  'running' => 'In progress',
                  'ended' => 'Ended',
                  _ => 'Not started',
                }} · ${item.present} present · ${item.late} late · '
                '${item.absent} absent',
            rate: item.attendanceRate,
            below:
                item.attendanceRate != null && item.attendanceRate! < threshold,
            onTap: () => context.push('/admin/sections/${item.sectionId}'),
          ),
        ),
      _serverPager(rows),
    ];
  }

  List<Widget> _studentList() {
    final rows = _students;
    if (rows == null || _listBusy && rows.items.isEmpty) {
      return const [AdminLoading(label: 'Loading students…')];
    }
    if (rows.items.isEmpty) {
      return const [
        CampusEmptyState(
          icon: Icons.person_off_outlined,
          title: 'No students match these filters',
        ),
      ];
    }
    return [
      for (final student in rows.items)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _ReportCard(
            title: student.studentName,
            subtitle: [
              student.studentNumber ?? 'No student number',
              if ((student.program ?? '').isNotEmpty) student.program!,
            ].join(' · '),
            line:
                '${student.present} present · ${student.late} late · '
                '${student.absent} absent · ${student.excused} excused',
            rate: student.attendanceRate,
            below: student.belowRequired,
          ),
        ),
      _serverPager(rows),
    ];
  }
}

/// One line of a report: what it is, its figures and its attendance rate.
class _ReportCard extends StatelessWidget {
  const _ReportCard({
    required this.title,
    required this.line,
    required this.rate,
    required this.below,
    this.subtitle,
    this.onTap,
  });

  final String title;
  final String? subtitle;
  final String line;
  final double? rate;
  final bool below;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return CampusCard(
      onTap: onTap,
      padding: const EdgeInsets.all(12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: text.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (subtitle != null)
                      Text(subtitle!, style: text.bodySmall),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text(
                    ratePercent(rate),
                    style: text.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (below)
                    Container(
                      color: tokens.deepMaroon,
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      child: Text(
                        'Below',
                        style: text.labelSmall?.copyWith(
                          color: tokens.gold,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(line, style: text.bodySmall?.copyWith(color: tokens.muted)),
          const SizedBox(height: 6),
          LinearProgressIndicator(
            value: (rate ?? 0) / 100,
            minHeight: 5,
            borderRadius: BorderRadius.zero,
            backgroundColor: tokens.borderSubtle,
            color: below
                ? tokens.deepMaroon
                : tokens.isDark
                ? tokens.gold
                : tokens.maroon,
          ),
        ],
      ),
    );
  }
}
