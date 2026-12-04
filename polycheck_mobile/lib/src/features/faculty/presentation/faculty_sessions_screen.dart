import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/database/session_cache.dart';
import '../../../core/polycheck_core.dart';
import '../data/session_list.dart';
import 'widgets/attendance_report_sheet.dart';
import 'widgets/cancel_session_sheet.dart';
import 'widgets/class_monitoring_form.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/reschedule_sheet.dart';
import 'widgets/room_swap_panel.dart';
import 'widgets/swap_room_sheet.dart';

/// Sessions directory. Optionally scoped by subject (route param) or section
/// (query param). The cockpit is the only activation surface.
class FacultySessionsScreen extends ConsumerStatefulWidget {
  const FacultySessionsScreen({super.key, this.subjectId, this.sectionId});

  final String? subjectId;
  final String? sectionId;

  @override
  ConsumerState<FacultySessionsScreen> createState() =>
      _FacultySessionsScreenState();
}

/// The tabs, in order. Upcoming covers scheduled and rescheduled classes that
/// are still ahead.
// A moved class stays under Upcoming with its "Rescheduled" tag; it has no tab
// of its own, as on the website.
enum _Tab { upcoming, live, completed, all }

const int _pageSize = 10;

class _FacultySessionsScreenState extends ConsumerState<FacultySessionsScreen> {
  bool _loading = true;
  String? _error;
  List<Session> _sessions = const <Session>[];

  /// Changes when a swap was asked, so the swap panel reads again.
  int _swapToken = 0;
  List<Section> _sections = const <Section>[];
  Subject? _subject;
  _Tab _tab = _Tab.upcoming;
  String _query = '';
  String _subjectFilter = '';
  String _sectionFilter = '';
  String _period = '';
  String _term = '';
  String _course = '';
  String _mode = '';
  String? _chosenTermKey;
  String _sort = '';
  int _page = 1;

  @override
  void initState() {
    super.initState();
    _sectionFilter = widget.sectionId ?? '';
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _load();
      _loadCurrentTerm();
    });
  }

  /// The term the administrator chose; without it the newest term with classes is used.
  Future<void> _loadCurrentTerm() async {
    try {
      final terms = await ref.read(sectionsApiProvider).getTerms();
      if (mounted) setState(() => _chosenTermKey = terms.currentTermKey);
    } on Object catch (_) {
      return;
    }
  }

  List<Term> get _terms =>
      listTerms(_sections.map((section) => section.semester));

  String? get _currentTermKey {
    final terms = _terms;
    return terms.any((term) => term.key == _chosenTermKey)
        ? _chosenTermKey
        : pickCurrentTerm(terms)?.key;
  }

  Future<void> _load() async {
    setState(() {
      _loading = _sessions.isEmpty;
      _error = null;
    });
    final user = ref.read(sessionProvider).user;
    final database = ref.read(appDatabaseProvider);
    try {
      final subjectsApi = ref.read(subjectsApiProvider);
      final sectionsApi = ref.read(sectionsApiProvider);
      final sessionsApi = ref.read(sessionsApiProvider);
      final sections = await sectionsApi.getSections();
      // Only the shown term's classes come down (the server used to send
      // every class ever). The administrator's current term is read first.
      final chosen =
          _chosenTermKey ??
          await sectionsApi
              .getTerms()
              .then<String?>((terms) => terms.currentTermKey)
              .catchError((Object _) => null);
      final terms = listTerms(sections.map((section) => section.semester));
      final current = terms.any((term) => term.key == chosen)
          ? chosen
          : pickCurrentTerm(terms)?.key;
      final sessions = await sessionsApi.getSessions(
        term: shownTermKey(_term, current, _sectionFilter),
      );
      if (user != null && user.role == UserRole.teacher) {
        try {
          await database.replaceSections(user.id, sections);
          await database.upsertSessions(user.id, sessions);
        } on Object catch (error) {
          debugPrint('Unable to cache professor sessions: $error');
        }
      }
      final subject = widget.subjectId == null
          ? null
          : await subjectsApi.getSubject(widget.subjectId!);
      if (!mounted) return;
      _showSessions(sections, sessions, subject);
    } on ApiRequestError catch (error) {
      if (error.isNetworkFailure && user?.role == UserRole.teacher) {
        final sections = (await database.watchSections(user!.id).first)
            .where((section) => section.teacherId == user.id)
            .toList();
        final sessions = (await readCachedSessions(
          database,
          user.id,
        )).where((session) => session.teacherId == user.id).toList();
        if (!mounted) return;
        if (sessions.isNotEmpty) {
          _showSessions(sections, sessions, _subject);
          return;
        }
      }
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load sessions: $error';
      });
    }
  }

  void _showSessions(
    List<Section> sections,
    List<Session> sessions,
    Subject? subject,
  ) {
    final scopedSections = widget.subjectId == null
        ? sections
        : sections
              .where((section) => section.subjectId == widget.subjectId)
              .toList();
    final sectionIds = scopedSections.map((section) => section.id).toSet();
    setState(() {
      _sessions = widget.subjectId == null
          ? sessions
          : sessions
                .where((session) => sectionIds.contains(session.sectionId))
                .toList();
      _sections = scopedSections;
      _subject = subject;
      _loading = false;
      _error = null;
    });
  }

  /// New session, already set to the section or subject being looked at.
  String _createPath() {
    final subjectId = widget.subjectId ?? _subjectFilter;
    final query = _sectionFilter.isNotEmpty
        ? '?sectionId=${Uri.encodeComponent(_sectionFilter)}'
        : subjectId.isNotEmpty
        ? '?subjectId=${Uri.encodeComponent(subjectId)}'
        : '';
    return '/faculty/sessions/create$query';
  }

  /// Any change to what is listed starts again from the first page.
  void _change(VoidCallback change) => setState(() {
    change();
    _page = 1;
  });

  void _clearFilters() => _change(() {
    _query = '';
    _subjectFilter = '';
    _sectionFilter = '';
    _period = '';
    _term = '';
    _course = '';
    _mode = '';
    _sort = '';
  });

  bool _inTab(Session session, String today) {
    final status = sessionListStatus(session, today);
    return switch (_tab) {
      _Tab.all => true,
      _Tab.upcoming =>
        status == SessionListStatus.scheduled ||
            status == SessionListStatus.rescheduled,
      _Tab.live => status == SessionListStatus.live,
      _Tab.completed => status == SessionListStatus.completed,
    };
  }

  List<ListFilter> _filters(Map<String, Section> sectionById) {
    final subjectNames = <String, String>{
      for (final session in _sessions)
        if (sectionById[session.sectionId] != null)
          sectionById[session.sectionId]!.subjectId: session.subjectName,
    };
    final subjects = [
      for (final entry in subjectNames.entries)
        ListOption(entry.key, entry.value),
    ]..sort((a, b) => a.label.compareTo(b.label));
    final sections = [
      for (final section in _sections)
        if (_subjectFilter.isEmpty || section.subjectId == _subjectFilter)
          ListOption(
            section.id,
            [
              formatSectionHeading(
                section: section.section,
                course: section.course,
              ),
              if (_subjectFilter.isEmpty) ?subjectNames[section.subjectId],
            ].join(' · '),
          ),
    ]..sort((a, b) => a.label.compareTo(b.label));
    return [
      termFilter(
        terms: _terms,
        currentTermKey: _currentTermKey,
        value: _term,
        startsOnCurrent: true,
        onChanged: (value) {
          _change(() {
            _term = value;
            _sectionFilter = '';
          });
          _load();
        },
      ),
      if (widget.subjectId == null)
        ListFilter(
          id: 'subject',
          label: 'Subject',
          allLabel: 'All subjects',
          value: _subjectFilter,
          options: subjects,
          onChanged: (value) => _change(() {
            _subjectFilter = value;
            // A section of another subject would hide everything.
            if (value.isNotEmpty &&
                sectionById[_sectionFilter]?.subjectId != value) {
              _sectionFilter = '';
            }
          }),
        ),
      ListFilter(
        id: 'section',
        label: 'Section',
        allLabel: 'All sections',
        value: _sectionFilter,
        options: sections,
        onChanged: (value) => _change(() => _sectionFilter = value),
      ),
      ListFilter(
        id: 'period',
        label: 'When',
        allLabel: 'Any date',
        value: _period,
        options: sessionPeriodOptions,
        onChanged: (value) => _change(() => _period = value),
      ),
      ListFilter(
        id: 'course',
        label: 'Course',
        allLabel: 'All courses',
        value: _course,
        options: [
          for (final course in {
            for (final section in _sections)
              if ((section.course ?? '').isNotEmpty) section.course!,
          })
            ListOption(course, course),
        ],
        onChanged: (value) => _change(() {
          _course = value;
          _sectionFilter = '';
        }),
      ),
      ListFilter(
        id: 'mode',
        label: 'Mode',
        allLabel: 'Face to face and online',
        value: _mode,
        options: const [
          ListOption('in_person', 'Face to face'),
          ListOption('online', 'Online'),
        ],
        onChanged: (value) => _change(() => _mode = value),
      ),
    ];
  }

  String _heading(Session session, Section? section) => section == null
      ? session.subjectName
      : '${session.subjectName} · '
            '${formatSectionHeading(section: section.section, course: section.course)}';

  Future<void> _cancel(Session session, Section? section) async {
    final cancelled = await showCancelSessionSheet(
      context,
      session: session,
      label: _heading(session, section),
    );
    if (!cancelled || !mounted) return;
    setState(() {
      _sessions = [
        for (final item in _sessions)
          if (item.id != session.id) item,
      ];
    });
    CampusToast.showIn(
      context,
      'Class cancelled. Your students were told.',
      tone: CampusToastTone.success,
    );
  }

  Future<void> _swapRooms(Session session, Section? section) async {
    final sent = await showSwapRoomSheet(
      context,
      session: session,
      label: _heading(session, section),
    );
    if (!sent || !mounted) return;
    setState(() => _swapToken++);
    CampusToast.showIn(
      context,
      'Asked to swap rooms. Nothing changes until they accept.',
      tone: CampusToastTone.success,
    );
  }

  Future<void> _reschedule(Session session, Section? section) async {
    final saved = await showRescheduleSheet(
      context,
      session: session,
      label: _heading(session, section),
    );
    if (saved == null || !mounted) return;
    setState(() {
      _sessions = [
        for (final item in _sessions) item.id == saved.id ? saved : item,
      ];
    });
    CampusToast.showIn(
      context,
      'Class rescheduled.',
      tone: CampusToastTone.success,
    );
  }

  /// Completed class: every student with their status and timestamp, as
  /// CSV or PDF.
  Future<void> _exportSession(Session session) async {
    final format = await showSessionExportSheet(
      context,
      title: 'Attendance export',
    );
    if (format == null || !mounted) return;
    if (format == 'form') {
      await downloadClassMonitoringForm(context, ref, session.id);
      return;
    }
    try {
      final download = await ref
          .read(docsApiProvider)
          .sessionAttendance(session.id, format: format);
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
    final sectionById = <String, Section>{
      for (final section in _sections) section.id: section,
    };
    final today = formatCampusDate();
    // An opened section is shown whatever its term is.
    final termKey = shownTermKey(_term, _currentTermKey, _sectionFilter);
    final matched = _sessions
        .where((session) {
          final section = sectionById[session.sectionId];
          if (termKey != null &&
              section != null &&
              section.semester.isNotEmpty &&
              !isInTerm(section.semester, termKey)) {
            return false;
          }
          if (_course.isNotEmpty && section?.course != _course) return false;
          if (_mode.isNotEmpty &&
              (session.mode == SessionMode.online) != (_mode == 'online')) {
            return false;
          }
          if (_subjectFilter.isNotEmpty &&
              section?.subjectId != _subjectFilter) {
            return false;
          }
          if (_sectionFilter.isNotEmpty &&
              session.sectionId != _sectionFilter) {
            return false;
          }
          if (!inSessionPeriod(session.date, _period, today)) return false;
          if (!_inTab(session, today)) return false;
          return matchesQuery(_query, [
            session.subjectName,
            if (section != null)
              formatSectionHeading(
                section: section.section,
                course: section.course,
              ),
            session.room,
            session.date,
          ]);
        })
        .toList(growable: false);
    final page = ListPage<Session>(
      sortSessions(matched, _sort, today),
      _page,
      size: _pageSize,
    );
    final activeCount = _sessions.where((session) => session.isActive).length;
    final user = ref.watch(sessionProvider).user;

    return FacultyScaffold(
      title: _subject == null ? 'Classes' : _subject!.name,
      subtitle: _subject == null
          ? '${_sessions.length} class(es) · $activeCount live'
          : '${_subject!.code} · ${_sessions.length} class(es)',
      floatingActionButton: AppTourTarget(
        id: 'faculty-create-session',
        child: FloatingActionButton(
          tooltip: 'Create session',
          backgroundColor: tokens.maroon,
          foregroundColor: Colors.white,
          shape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero),
          onPressed: () => context.push(_createPath()),
          child: const Icon(Icons.add),
        ),
      ),
      body: _loading
          ? const FacultyLoading(label: 'Loading sessions.')
          : _error != null && _sessions.isEmpty
          ? FacultyError(message: _error!, onRetry: _load)
          : FacultyPageBody(
              refresh: _load,
              // Room for the last card above the create button.
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 88),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (user?.role == UserRole.teacher)
                    RoomSwapPanel(reloadToken: _swapToken, onSwapped: _load),
                  ListControls(
                    query: _query,
                    searchHint: 'Subject, section, room or date',
                    onQueryChanged: (value) => _change(() => _query = value),
                    filters: () => _filters(sectionById),
                    sort: _sort,
                    sortOptions: sessionSortOptions,
                    onSortChanged: (value) => _change(() => _sort = value),
                    onClear: _clearFilters,
                  ),
                  const SizedBox(height: 10),
                  FacultyTabs(
                    labels: const [
                      'Upcoming & today',
                      'Live',
                      'Completed',
                      'All',
                    ],
                    selectedIndex: _tab.index,
                    onSelected: (index) =>
                        _change(() => _tab = _Tab.values[index]),
                  ),
                  const SizedBox(height: 10),
                  if (_sessions.isEmpty)
                    FacultyEmptyState(
                      icon: Icons.qr_code_2,
                      title: 'No classes here yet',
                      message:
                          'Create a class to open its live screen and show '
                          'the attendance QR.',
                      actionLabel: 'Create class',
                      onAction: () => context.push(_createPath()),
                    )
                  else if (matched.isEmpty)
                    FacultyEmptyState(
                      icon: Icons.filter_alt_off_outlined,
                      title: 'No classes match',
                      message: 'Change the search, filters or tab.',
                      actionLabel: 'Clear filters',
                      onAction: () {
                        _clearFilters();
                        setState(() => _tab = _Tab.all);
                      },
                    )
                  else ...[
                    for (final session in page.items)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _SessionCard(
                          session: session,
                          heading: _heading(
                            session,
                            sectionById[session.sectionId],
                          ),
                          today: today,
                          onOpen: () =>
                              context.push('/faculty/sessions/${session.id}'),
                          onReschedule:
                              canReschedule(session) &&
                                  user?.id == session.teacherId
                              ? () => _reschedule(
                                  session,
                                  sectionById[session.sectionId],
                                )
                              : null,
                          onSwap:
                              canReschedule(session) &&
                                  user?.id == session.teacherId &&
                                  session.mode != SessionMode.online &&
                                  session.roomId != null
                              ? () => _swapRooms(
                                  session,
                                  sectionById[session.sectionId],
                                )
                              : null,
                          onCancel:
                              canReschedule(session) &&
                                  user?.id == session.teacherId
                              ? () => _cancel(
                                  session,
                                  sectionById[session.sectionId],
                                )
                              : null,
                          onExport:
                              sessionListStatus(session, today) ==
                                  SessionListStatus.completed
                              ? () => _exportSession(session)
                              : null,
                        ),
                      ),
                    ListPager(
                      page: page,
                      onChanged: (value) => setState(() => _page = value),
                    ),
                  ],
                ],
              ),
            ),
    );
  }
}

class _SessionCard extends StatelessWidget {
  const _SessionCard({
    required this.session,
    required this.heading,
    required this.today,
    required this.onOpen,
    this.onReschedule,
    this.onSwap,
    this.onCancel,
    this.onExport,
  });

  final Session session;
  final String heading;
  final String today;
  final VoidCallback onOpen;
  final VoidCallback? onReschedule;
  final VoidCallback? onSwap;
  final VoidCallback? onCancel;
  final VoidCallback? onExport;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final room = (session.room ?? '').trim();
    final from = session.rescheduledFromDate;
    return CampusCard(
      onTap: onOpen,
      child: Row(
        children: [
          DateTile(session.date, today: session.date == today),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  heading,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: text.titleSmall?.copyWith(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 2),
                Text(
                  '${formatDisplayDate(session.date)} · '
                  '${formatTime(session.startTime)} – '
                  '${formatTime(session.endTime)}',
                  style: text.bodySmall?.copyWith(color: tokens.muted),
                ),
                const SizedBox(height: 2),
                // Every class says whether it meets in a room or online.
                Row(
                  key: ValueKey<String>('session-mode-${session.id}'),
                  children: [
                    Icon(
                      session.mode == SessionMode.online
                          ? Icons.videocam_outlined
                          : Icons.place_outlined,
                      size: 14,
                      color: tokens.isDark ? tokens.gold : tokens.maroon,
                    ),
                    const SizedBox(width: 4),
                    Flexible(
                      child: Text(
                        session.mode == SessionMode.online
                            ? 'Online'
                            : room.isEmpty
                            ? 'Face to face'
                            : 'Face to face · $room',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: text.labelSmall?.copyWith(
                          fontWeight: FontWeight.w700,
                          color: tokens.isDark ? tokens.gold : tokens.maroon,
                        ),
                      ),
                    ),
                  ],
                ),
                if (wasRescheduled(session)) ...[
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      FacultyPill(
                        label: 'RESCHEDULED',
                        icon: Icons.event_repeat,
                        background: tokens.deepMaroon,
                        foreground: tokens.gold,
                        border: tokens.gold,
                      ),
                      if (from != null && from.isNotEmpty)
                        Text(
                          'from $from'
                          '${session.originalScheduleTime == null ? '' : ', ${session.originalScheduleTime}'}',
                          style: text.labelSmall?.copyWith(color: tokens.muted),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(width: 6),
          if (session.isActive)
            FacultyPill(
              label: 'LIVE',
              background: tokens.gold,
              foreground: tokens.deepMaroon,
              border: tokens.gold,
            )
          else if (onExport != null &&
              sessionListStatus(session, today) == SessionListStatus.completed)
            IconButton(
              key: ValueKey<String>('export-${session.id}'),
              tooltip: 'Export attendance',
              onPressed: onExport,
              icon: Icon(
                Icons.ios_share,
                color: tokens.isDark ? tokens.gold : tokens.maroon,
              ),
            )
          else if (onReschedule != null || onSwap != null || onCancel != null)
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (onReschedule != null)
                  IconButton(
                    key: ValueKey<String>('reschedule-${session.id}'),
                    tooltip: 'Reschedule',
                    onPressed: onReschedule,
                    icon: Icon(
                      Icons.edit_calendar_outlined,
                      color: tokens.isDark ? tokens.gold : tokens.maroon,
                    ),
                  ),
                if (onSwap != null)
                  IconButton(
                    key: ValueKey<String>('swap-${session.id}'),
                    tooltip: 'Swap rooms',
                    onPressed: onSwap,
                    icon: Icon(
                      Icons.swap_horiz,
                      color: tokens.isDark ? tokens.gold : tokens.maroon,
                    ),
                  ),
                if (onCancel != null)
                  IconButton(
                    key: ValueKey<String>('cancel-${session.id}'),
                    tooltip: 'Cancel class',
                    onPressed: onCancel,
                    icon: Icon(Icons.event_busy_outlined, color: tokens.muted),
                  ),
              ],
            )
          else
            Icon(Icons.chevron_right, color: tokens.muted),
        ],
      ),
    );
  }
}
