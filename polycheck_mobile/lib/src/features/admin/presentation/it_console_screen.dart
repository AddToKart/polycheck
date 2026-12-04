import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_providers.dart';
import '../../../core/api/it_api.dart';
import '../../../core/network/api_error.dart';
import '../../../core/theme/brand_theme.dart';
import '../../../core/utils/campus_courses.dart';
import '../../../core/utils/display_format.dart';
import '../../../core/widgets/campus_empty_state.dart';
import '../../../core/widgets/list_controls.dart';
import '../../../core/widgets/page_parts.dart';
import '../../../core/widgets/paged_list.dart';
import '../domain/admin_access.dart';
import '../domain/it_console_copy.dart';
import 'widgets/admin_common.dart';
import 'widgets/it_account_sheet.dart';
import 'widgets/it_console_parts.dart';
import 'widgets/ops_health_section.dart';

const int _pageSize = 20;

/// Loaded list state for one tab.
class _Slot<T> {
  ItPage<T>? page;
  bool loading = false;
  String? error;
  int ticket = 0;
}

/// IT coordinator console: help someone who is locked out, end a device you
/// do not trust, see every change made here, and check the system. Every
/// change asks why and is saved in the audit log. Super admins do not get
/// this screen; they manage accounts from User management.
class ItConsoleScreen extends ConsumerStatefulWidget {
  const ItConsoleScreen({super.key});

  @override
  ConsumerState<ItConsoleScreen> createState() => _ItConsoleScreenState();
}

class _ItConsoleScreenState extends ConsumerState<ItConsoleScreen> {
  final TextEditingController _reason = TextEditingController();
  Timer? _debounce;
  String _tab = 'accounts';
  DateTime _now = DateTime.now();

  ItOverview? _overview;
  String? _overviewError;

  // Accounts.
  final _Slot<ItAccount> _accounts = _Slot<ItAccount>();
  String _aQuery = '';
  String _aRole = '';
  String _aStatus = '';
  String _aSignedIn = '';
  String _aTwoStep = '';
  String _aSetup = '';
  String _aProgram = '';
  String _aSort = '';
  int _aPage = 1;

  // Signed-in devices.
  final _Slot<ItSession> _sessions = _Slot<ItSession>();
  String _sQuery = '';
  String _sRole = '';
  String _sDevice = '';
  String _sSince = '';
  String _sActivity = '';
  String _sSort = '';
  int _sPage = 1;

  // IT activity.
  final _Slot<ItActivityEntry> _activity = _Slot<ItActivityEntry>();
  String _kind = '';
  String _mine = '';
  String _from = '';
  String _to = '';
  int _actPage = 1;

  // System checks.
  ItDiagnosticsView? _diagnostics;
  String? _diagnosticsError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _loadOverview();
      _loadTab();
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _refreshAll() async {
    await Future.wait(<Future<void>>[_loadOverview(), _loadTab()]);
  }

  Future<void> _loadOverview() async {
    try {
      final overview = await ref.read(itApiProvider).overview();
      if (!mounted) return;
      setState(() {
        _overview = overview;
        _overviewError = null;
      });
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _overviewError = error.message);
    }
  }

  Future<void> _loadTab() => switch (_tab) {
    'sessions' => _loadSessions(),
    'activity' => _loadActivity(),
    'checks' => _loadDiagnostics(),
    _ => _loadAccounts(),
  };

  String? _blank(String value) => value.isEmpty ? null : value;

  Future<void> _loadInto<T>(
    _Slot<T> slot,
    Future<ItPage<T>> Function() fetch,
  ) async {
    final ticket = ++slot.ticket;
    setState(() {
      slot.loading = true;
      slot.error = null;
    });
    try {
      final page = await fetch();
      if (!mounted || ticket != slot.ticket) return;
      setState(() {
        slot.page = page;
        _now = DateTime.now();
      });
    } on ApiRequestError catch (error) {
      if (mounted && ticket == slot.ticket) {
        setState(() => slot.error = error.message);
      }
    } finally {
      if (mounted && ticket == slot.ticket) {
        setState(() => slot.loading = false);
      }
    }
  }

  Future<void> _loadAccounts() => _loadInto(
    _accounts,
    () => ref
        .read(itApiProvider)
        .accounts(
          q: _blank(_aQuery.trim()),
          role: _blank(_aRole),
          status: _blank(_aStatus),
          signedIn: _blank(_aSignedIn),
          twoStep: _blank(_aTwoStep),
          setup: _blank(_aSetup),
          program: _blank(_aProgram),
          sort: _blank(_aSort),
          page: _aPage,
          pageSize: _pageSize,
        ),
  );

  Future<void> _loadSessions() => _loadInto(
    _sessions,
    () => ref
        .read(itApiProvider)
        .sessions(
          q: _blank(_sQuery.trim()),
          role: _blank(_sRole),
          device: _blank(_sDevice),
          since: _blank(_sSince),
          activity: _blank(_sActivity),
          sort: _blank(_sSort),
          page: _sPage,
          pageSize: _pageSize,
        ),
  );

  Future<void> _loadActivity() => _loadInto(
    _activity,
    () => ref
        .read(itApiProvider)
        .activity(
          kind: _blank(_kind),
          mine: _mine == 'true',
          from: _blank(_from),
          to: _blank(_to),
          page: _actPage,
          pageSize: _pageSize,
        ),
  );

  Future<void> _loadDiagnostics() async {
    try {
      final data = await ref.read(itApiProvider).diagnostics();
      if (!mounted) return;
      setState(() {
        _diagnostics = data;
        _diagnosticsError = null;
      });
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _diagnosticsError = error.message);
    }
  }

  void _openTab(String tab, [VoidCallback? setFilters]) {
    setState(() {
      _tab = tab;
      setFilters?.call();
    });
    _loadTab();
  }

  /// Any change to a list's filters starts again from its first page.
  void _changeAccounts(VoidCallback change) {
    setState(() {
      change();
      _aPage = 1;
    });
    _loadAccounts();
  }

  void _changeSessions(VoidCallback change) {
    setState(() {
      change();
      _sPage = 1;
    });
    _loadSessions();
  }

  void _changeActivity(VoidCallback change) {
    setState(() {
      change();
      _actPage = 1;
    });
    _loadActivity();
  }

  void _search(String value, void Function(String) set, VoidCallback reload) {
    setState(() => set(value));
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (mounted) reload();
    });
  }

  void _afterChange() {
    _loadOverview();
    _loadTab();
  }

  Future<void> _openAccount(String id) =>
      showItAccountSheet(context, id, onChanged: _afterChange);

  void _clearAccountFilters() {
    _aQuery = '';
    _aRole = '';
    _aStatus = '';
    _aSignedIn = '';
    _aTwoStep = '';
    _aSetup = '';
    _aProgram = '';
    _aSort = '';
  }

  void _clearSessionFilters() {
    _sQuery = '';
    _sRole = '';
    _sDevice = '';
    _sSince = '';
    _sActivity = '';
    _sSort = '';
  }

  @override
  Widget build(BuildContext context) {
    final overview = _overview;
    return AdminScaffold(
      title: 'IT console',
      subtitle: 'Accounts, signed-in devices and system checks',
      section: AdminSection.itConsole,
      actions: <Widget>[
        IconButton(
          tooltip: 'Refresh',
          onPressed: _refreshAll,
          icon: const Icon(Icons.refresh),
        ),
      ],
      body: RefreshIndicator(
        onRefresh: _refreshAll,
        child: ListView(
          key: const ValueKey('it-console-list'),
          padding: const EdgeInsets.all(16),
          children: <Widget>[
            Text(
              'Help someone who is locked out, end a device you do not '
              'trust, and check that email, storage and background jobs '
              'work. Every change asks why and is saved in the audit log.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            if (overview != null)
              SummaryTiles(figures: _figures(overview))
            else if (_overviewError != null)
              AdminErrorState(message: _overviewError!, onRetry: _loadOverview)
            else
              const AdminLoading(label: 'Reading the figures…'),
            const SizedBox(height: 14),
            StatusTabs(
              value: _tab,
              onChanged: _openTab,
              tabs: <StatusTab>[
                StatusTab('accounts', 'Accounts', overview?.accountsTotal),
                StatusTab('sessions', 'Devices', overview?.sessionsTotal),
                StatusTab(
                  'activity',
                  'IT activity',
                  overview?.actionsLast7Days,
                ),
                const StatusTab('checks', 'System checks'),
              ],
            ),
            const SizedBox(height: 12),
            ...switch (_tab) {
              'sessions' => _sessionsTab(context),
              'activity' => _activityTab(context),
              'checks' => _checksTab(context),
              _ => _accountsTab(context),
            },
          ],
        ),
      ),
    );
  }

  List<SummaryFigure> _figures(ItOverview o) => <SummaryFigure>[
    SummaryFigure(
      'Signed in now',
      '${o.peopleSignedIn}',
      caption:
          '${o.sessionsTotal} sessions: ${o.mobileSessions} on phones, '
          '${o.webSessions} in browsers',
      icon: Icons.devices_outlined,
      hero: true,
      onTap: () => _openTab('sessions', _clearSessionFilters),
    ),
    SummaryFigure(
      'Disabled',
      '${o.disabled}',
      caption: 'Cannot sign in',
      icon: Icons.person_off_outlined,
      onTap: () => _openTab('accounts', () {
        _clearAccountFilters();
        _aStatus = 'disabled';
        _aPage = 1;
      }),
    ),
    SummaryFigure(
      'Waiting on a password',
      '${o.mustChangePassword + o.invited}',
      caption: '${o.mustChangePassword} temporary · ${o.invited} not activated',
      icon: Icons.key_outlined,
      onTap: () => _openTab('accounts', () {
        _clearAccountFilters();
        _aSetup = 'must_change';
        _aPage = 1;
      }),
    ),
    SummaryFigure(
      'Staff without two-step',
      '${o.staffWithoutTwoStep}',
      caption: 'Password only',
      icon: Icons.gpp_maybe_outlined,
      onTap: () => _openTab('accounts', () {
        _clearAccountFilters();
        _aRole = 'teacher';
        _aTwoStep = 'off';
        _aPage = 1;
      }),
    ),
    SummaryFigure(
      'IT changes, 7 days',
      '${o.actionsLast7Days}',
      caption: '${o.twoStepLockouts24h} two-step lockouts today',
      icon: Icons.history,
      onTap: () => _openTab('activity'),
    ),
  ];

  Widget _intro(String text) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: Text(
      text,
      style: Theme.of(
        context,
      ).textTheme.bodySmall?.copyWith(color: BrandTheme.of(context).muted),
    ),
  );

  List<Widget> _listBody<T>({
    required _Slot<T> slot,
    required String loadingLabel,
    required Widget empty,
    required Widget Function(T item) row,
    required int page,
    required ValueChanged<int> onPage,
    required VoidCallback onRetry,
    required String noun,
  }) {
    final data = slot.page;
    if (slot.error != null && data == null) {
      return <Widget>[AdminErrorState(message: slot.error!, onRetry: onRetry)];
    }
    if (data == null) {
      return <Widget>[
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 30),
          child: AdminLoading(label: loadingLabel),
        ),
      ];
    }
    final pages = (data.total / _pageSize).ceil();
    return <Widget>[
      Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Text(
          slot.loading
              ? 'Updating…'
              : '${data.total} $noun${data.total == 1 ? '' : 's'}',
          style: Theme.of(
            context,
          ).textTheme.labelLarge?.copyWith(fontWeight: FontWeight.w700),
        ),
      ),
      if (data.items.isEmpty)
        empty
      else
        for (final item in data.items)
          Padding(padding: const EdgeInsets.only(bottom: 8), child: row(item)),
      ListPager(
        page: ListPage<T>.server(
          data.items,
          page: page,
          size: _pageSize,
          total: data.total,
          pages: pages,
        ),
        onChanged: onPage,
      ),
    ];
  }

  List<Widget> _accountsTab(BuildContext context) => <Widget>[
    _intro(
      'Every account, with its state and where it is signed in. Tap one for '
      'its devices, history and actions. Administrator and IT coordinator '
      'accounts are changed by a super admin.',
    ),
    ListControls(
      query: _aQuery,
      searchHint: 'Name, student number or email',
      onQueryChanged: (value) =>
          _search(value, (v) => _aQuery = v, () => _changeAccounts(() {})),
      filters: () => <ListFilter>[
        ListFilter(
          id: 'role',
          label: 'Role',
          allLabel: 'Everyone',
          value: _aRole,
          options: const <ListOption>[
            ListOption('student', 'Students'),
            ListOption('teacher', 'Professors'),
          ],
          onChanged: (value) => _changeAccounts(() => _aRole = value),
        ),
        ListFilter(
          id: 'status',
          label: 'Status',
          allLabel: 'Any status',
          value: _aStatus,
          options: const <ListOption>[
            ListOption('active', 'Active'),
            ListOption('disabled', 'Disabled'),
          ],
          onChanged: (value) => _changeAccounts(() => _aStatus = value),
        ),
        ListFilter(
          id: 'signedIn',
          label: 'Signed in',
          allLabel: 'Either',
          value: _aSignedIn,
          options: const <ListOption>[
            ListOption('yes', 'Signed in somewhere'),
            ListOption('no', 'Not signed in'),
          ],
          onChanged: (value) => _changeAccounts(() => _aSignedIn = value),
        ),
        ListFilter(
          id: 'twoStep',
          label: 'Two-step sign-in',
          allLabel: 'Either',
          value: _aTwoStep,
          options: const <ListOption>[
            ListOption('on', 'On'),
            ListOption('off', 'Off'),
          ],
          onChanged: (value) => _changeAccounts(() => _aTwoStep = value),
        ),
        ListFilter(
          id: 'setup',
          label: 'Password',
          allLabel: 'Any',
          value: _aSetup,
          options: const <ListOption>[
            ListOption('must_change', 'Must change a temporary password'),
            ListOption('invited', 'Invited, not activated yet'),
          ],
          onChanged: (value) => _changeAccounts(() => _aSetup = value),
        ),
        ListFilter(
          id: 'program',
          label: 'Program',
          allLabel: 'All programs',
          value: _aProgram,
          options: <ListOption>[
            for (final course in campusCourses)
              ListOption(course.code, '${course.code} · ${course.name}'),
          ],
          onChanged: (value) => _changeAccounts(() => _aProgram = value),
        ),
      ],
      sort: _aSort,
      sortOptions: const <ListOption>[
        ListOption('', 'Name (A–Z)'),
        ListOption('newest', 'Newest accounts'),
        ListOption('sessions', 'Most devices signed in'),
      ],
      onSortChanged: (value) => _changeAccounts(() => _aSort = value),
      onClear: () => _changeAccounts(_clearAccountFilters),
    ),
    const SizedBox(height: 10),
    ..._listBody<ItAccount>(
      slot: _accounts,
      loadingLabel: 'Loading accounts…',
      noun: 'account',
      empty: const CampusEmptyState(
        icon: Icons.search_off,
        title: 'No accounts match',
        message: 'Change the search or clear the filters.',
      ),
      row: (account) => ItAccountCard(
        account: account,
        now: _now,
        onTap: () => _openAccount(account.id),
      ),
      page: _aPage,
      onPage: (next) {
        setState(() => _aPage = next);
        _loadAccounts();
      },
      onRetry: _loadAccounts,
    ),
  ];

  List<Widget> _sessionsTab(BuildContext context) => <Widget>[
    _intro(
      'Every phone and browser signed in right now. End one device you do '
      'not trust; the person’s other devices stay signed in.',
    ),
    ListControls(
      query: _sQuery,
      searchHint: 'Name, student number or email',
      onQueryChanged: (value) =>
          _search(value, (v) => _sQuery = v, () => _changeSessions(() {})),
      filters: () => <ListFilter>[
        ListFilter(
          id: 'role',
          label: 'Role',
          allLabel: 'Everyone',
          value: _sRole,
          options: const <ListOption>[
            ListOption('student', 'Students'),
            ListOption('teacher', 'Professors'),
            ListOption('super_admin', 'Administrators'),
          ],
          onChanged: (value) => _changeSessions(() => _sRole = value),
        ),
        ListFilter(
          id: 'device',
          label: 'Device',
          allLabel: 'Any device',
          value: _sDevice,
          options: <ListOption>[
            for (final entry in itDeviceLabels.entries)
              ListOption(entry.key, entry.value),
          ],
          onChanged: (value) => _changeSessions(() => _sDevice = value),
        ),
        ListFilter(
          id: 'activity',
          label: 'Last used',
          allLabel: 'Any time',
          value: _sActivity,
          options: const <ListOption>[
            ListOption('recent', 'In the last 24 hours'),
            ListOption('quiet', 'Not for 7 days or more'),
          ],
          onChanged: (value) => _changeSessions(() => _sActivity = value),
        ),
        ListFilter(
          id: 'since',
          label: 'Signed in',
          allLabel: 'Any time',
          value: _sSince,
          options: const <ListOption>[
            ListOption('hour', 'In the last hour'),
            ListOption('day', 'In the last 24 hours'),
            ListOption('week', 'In the last 7 days'),
          ],
          onChanged: (value) => _changeSessions(() => _sSince = value),
        ),
      ],
      sort: _sSort,
      sortOptions: const <ListOption>[
        ListOption('', 'Most recently used'),
        ListOption('newest', 'Newest sign-ins'),
        ListOption('oldest', 'Oldest sign-ins'),
        ListOption('expiring', 'Ending soonest'),
      ],
      onSortChanged: (value) => _changeSessions(() => _sSort = value),
      onClear: () => _changeSessions(_clearSessionFilters),
    ),
    const SizedBox(height: 10),
    ..._listBody<ItSession>(
      slot: _sessions,
      loadingLabel: 'Loading signed-in devices…',
      noun: 'signed-in device',
      empty: const CampusEmptyState(
        icon: Icons.devices_other,
        title: 'No devices match',
        message: 'Change the search or clear the filters.',
      ),
      row: (session) => ItSessionCard(
        session: session,
        now: _now,
        onOpenPerson: () => _openAccount(session.userId),
        onEnd: () async {
          if (await runItEndSession(context, ref, _reason, session)) {
            _afterChange();
          }
        },
      ),
      page: _sPage,
      onPage: (next) {
        setState(() => _sPage = next);
        _loadSessions();
      },
      onRetry: _loadSessions,
    ),
  ];

  List<Widget> _activityTab(BuildContext context) => <Widget>[
    _intro(
      'Every change made from this console, by any IT coordinator, with the '
      'reason they gave. Tap one to open the account.',
    ),
    ListControls(
      query: '',
      showSearch: false,
      searchHint: 'Filter by kind of change, who made it, or date',
      onQueryChanged: (_) {},
      filters: () => <ListFilter>[
        ListFilter(
          id: 'kind',
          label: 'Change',
          allLabel: 'Every change',
          value: _kind,
          options: <ListOption>[
            for (final entry in itActivityLabels.entries)
              ListOption(entry.key, entry.value),
          ],
          onChanged: (value) => _changeActivity(() => _kind = value),
        ),
        ListFilter(
          id: 'mine',
          label: 'Made by',
          allLabel: 'Any IT coordinator',
          value: _mine,
          options: const <ListOption>[ListOption('true', 'Me')],
          onChanged: (value) => _changeActivity(() => _mine = value),
        ),
        dateFilter(
          context,
          from: _from,
          to: _to,
          onChanged: (from, to) => _changeActivity(() {
            _from = from;
            _to = to;
          }),
        ),
      ],
      onClear: () => _changeActivity(() {
        _kind = '';
        _mine = '';
        _from = '';
        _to = '';
      }),
    ),
    const SizedBox(height: 10),
    ..._listBody<ItActivityEntry>(
      slot: _activity,
      loadingLabel: 'Loading IT activity…',
      noun: 'change',
      empty: const CampusEmptyState(
        icon: Icons.history,
        title: 'No IT changes',
        message:
            'Disabling an account, signing someone out or issuing a '
            'temporary password is listed here with its reason.',
      ),
      row: (entry) => ItActivityCard(
        entry: entry,
        now: _now,
        onOpenPerson: entry.targetId == null
            ? null
            : () => _openAccount(entry.targetId!),
      ),
      page: _actPage,
      onPage: (next) {
        setState(() => _actPage = next);
        _loadActivity();
      },
      onRetry: _loadActivity,
    ),
  ];

  List<Widget> _checksTab(BuildContext context) {
    final data = _diagnostics;
    if (_diagnosticsError != null && data == null) {
      return <Widget>[
        AdminErrorState(message: _diagnosticsError!, onRetry: _loadDiagnostics),
      ];
    }
    if (data == null) {
      return const <Widget>[AdminLoading(label: 'Running the checks…')];
    }
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final mail = data.mail;
    final storage = data.storage;
    final problems = itDiagnosticsProblems(data);
    return <Widget>[
      AdminInfoBanner(
        icon: problems.isEmpty
            ? Icons.check_circle_outline
            : Icons.warning_amber_outlined,
        tone: problems.isEmpty ? AdminInfoTone.info : AdminInfoTone.warning,
        message: problems.isEmpty
            ? 'Everything checked is working.'
            : '${problems.length} thing${problems.length == 1 ? ' needs' : 's need'} '
                  'attention:\n• ${problems.join('\n• ')}',
      ),
      const SizedBox(height: 12),
      OpsHealthSection(diagnostics: data),
      const SizedBox(height: 14),
      TitledPanel(
        title: 'Background jobs',
        description: 'Emails, imports and similar work the server does itself',
        icon: Icons.settings_suggest_outlined,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            for (final queue in data.queues)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: _QueueBlock(queue: queue),
              ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      TitledPanel(
        title: 'Email',
        description: 'Invitations, reset links and sign-in codes',
        icon: Icons.mail_outline,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _fact(
              'Sending',
              mail['configured'] == true
                  ? 'On (${mail['driver']})'
                  : 'Off: no provider set up',
            ),
            _fact('Sent today', '${mail['sentToday']} of ${mail['dailyCap']}'),
            _fact(
              'Waiting / sending',
              '${mail['queued'] ?? 0} / ${mail['sending'] ?? 0}',
            ),
            _fact('Failed, last 7 days', '${mail['failedLast7Days'] ?? 0}'),
            _fact(
              'Last sent',
              mail['lastSentAt'] == null
                  ? 'Never'
                  : formatDateTime(mail['lastSentAt'] as String),
            ),
            _fact(
              'Delivery receipts',
              mail['webhookConfigured'] == true ? 'On' : 'Off',
            ),
          ],
        ),
      ),
      const SizedBox(height: 12),
      TitledPanel(
        title: 'File storage',
        description: 'Class photos, proofs and report screenshots',
        icon: Icons.storage_outlined,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _fact(
              'Where',
              storage['driver'] == 's3' ? 'S3 bucket' : 'Server disk',
            ),
            _fact(
              'Test write',
              storage['writable'] == true
                  ? 'Worked in ${storage['latencyMs'] ?? 0} ms'
                  : 'Failed: ${storage['error'] ?? 'unknown error'}',
            ),
          ],
        ),
      ),
      const SizedBox(height: 10),
      Text(
        'Job data and email contents are never shown here, only counts and '
        'error reasons.',
        style: text.labelSmall?.copyWith(color: tokens.muted),
      ),
    ];
  }

  Widget _fact(String label, String value) {
    final text = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 130,
            child: Text(
              label,
              style: text.bodySmall?.copyWith(
                color: BrandTheme.of(context).muted,
              ),
            ),
          ),
          Expanded(child: Text(value, style: text.bodySmall)),
        ],
      ),
    );
  }
}

/// What needs attention in the checks, in plain words.
List<String> itDiagnosticsProblems(ItDiagnosticsView data) {
  final problems = <String>[
    for (final alert in data.alerts.where((alert) => alert.down)) alert.message,
  ];
  for (final queue in data.queues) {
    final failed = queue.counts['failed'] ?? 0;
    if (!queue.available) {
      problems.add('${queue.label}: the job queue is not reachable.');
    } else if (failed > 0) {
      problems.add('${queue.label}: $failed failed.');
    }
  }
  if (data.mail['configured'] != true) {
    problems.add('Email is off: invitations and reset links cannot be sent.');
  }
  if (data.storage['writable'] != true) {
    problems.add('File storage refused a test write.');
  }
  return problems;
}

class _QueueBlock extends StatelessWidget {
  const _QueueBlock({required this.queue});
  final QueueView queue;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final failed = queue.counts['failed'] ?? 0;
    final edge = !queue.available
        ? const Color(0xFFD97706)
        : failed > 0
        ? const Color(0xFFB91C1C)
        : const Color(0xFF059669);
    return Container(
      key: ValueKey('it-queue-${queue.name}'),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        border: Border(
          top: BorderSide(color: edge, width: 3),
          left: BorderSide(color: tokens.borderSubtle),
          right: BorderSide(color: tokens.borderSubtle),
          bottom: BorderSide(color: tokens.borderSubtle),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            queue.label,
            style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
          ),
          if (!queue.available)
            Text(
              'Not reachable: Redis is not set up or not answering.',
              style: text.bodySmall,
            )
          else ...<Widget>[
            const SizedBox(height: 6),
            Row(
              children: <Widget>[
                for (final (label, key) in const <(String, String)>[
                  ('Waiting', 'waiting'),
                  ('Running', 'active'),
                  ('Delayed', 'delayed'),
                  ('Failed', 'failed'),
                ])
                  Expanded(
                    child: Container(
                      margin: const EdgeInsets.only(right: 4),
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      color: tokens.campus,
                      child: Column(
                        children: <Widget>[
                          Text(
                            label.toUpperCase(),
                            style: text.labelSmall?.copyWith(
                              fontSize: 9,
                              color: tokens.muted,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          Text(
                            '${queue.counts[key] ?? 0}',
                            style: text.titleMedium?.copyWith(
                              fontWeight: FontWeight.w700,
                              color: key == 'failed' && failed > 0
                                  ? const Color(0xFFB91C1C)
                                  : null,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
            for (final failure in queue.failureDetails)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(
                  '${failure.jobName} · ${failure.attempts} tries: '
                  '${failure.reason}',
                  style: text.labelSmall,
                ),
              ),
          ],
        ],
      ),
    );
  }
}
