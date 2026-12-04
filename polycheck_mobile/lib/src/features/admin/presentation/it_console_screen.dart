import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_providers.dart';
import '../../../core/api/it_api.dart';
import '../../../core/network/api_error.dart';
import '../../../core/theme/brand_theme.dart';
import '../../../core/utils/display_format.dart';
import '../../../core/widgets/campus_button.dart';
import '../../../core/widgets/campus_dialog.dart';
import '../../../core/widgets/campus_text_field.dart';
import '../../../core/widgets/campus_toast.dart';
import '../domain/admin_access.dart';
import 'widgets/admin_common.dart';
import 'widgets/credential_result_dialog.dart';
import 'widgets/ops_health_section.dart';

const Map<String, String> _roles = <String, String>{
  'student': 'Student',
  'teacher': 'Professor',
  'super_admin': 'Administrator',
};

/// IT coordinator console: lock down an account, see and end sign-in
/// sessions, and read diagnostics. Every change needs a reason (audited).
class ItConsoleScreen extends StatelessWidget {
  const ItConsoleScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 3,
      child: AdminScaffold(
        title: 'IT console',
        subtitle: 'Accounts, sign-in sessions and diagnostics',
        section: AdminSection.itConsole,
        body: const Column(
          children: <Widget>[
            TabBar(
              isScrollable: true,
              tabs: <Widget>[
                Tab(text: 'Accounts'),
                Tab(text: 'Sessions'),
                Tab(text: 'Diagnostics'),
              ],
            ),
            Expanded(
              child: TabBarView(
                children: <Widget>[
                  _AccountsTab(),
                  _SessionsTab(),
                  _DiagnosticsTab(),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Asks for the reason saved in the audit log. The controller is owned by the
/// calling State so it outlives the dialog's exit animation.
Future<String?> _askReason(
  BuildContext context,
  TextEditingController controller, {
  required String title,
  required String description,
  required String verb,
}) async {
  controller.clear();
  final ok = await showCampusDialog<bool>(
    context,
    title: title,
    description: description,
    child: CampusTextField(
      key: const ValueKey('it-reason'),
      controller: controller,
      label: 'Reason (saved in the audit log)',
      hint: 'For example: phone stolen, reported in person',
      maxLength: 300,
    ),
    actionBuilders: <CampusDialogActionBuilder>[
      (dialogContext) => TextButton(
        onPressed: () => Navigator.of(dialogContext).pop(false),
        child: const Text('Cancel'),
      ),
      (dialogContext) => CampusButton(
        label: verb,
        expand: false,
        height: 44,
        onPressed: () => Navigator.of(dialogContext).pop(true),
      ),
    ],
  );
  if (ok != true) return null;
  final reason = controller.text.trim();
  if (reason.length < 5) {
    if (context.mounted) {
      CampusToast.showIn(
        context,
        'Say why, in at least 5 characters.',
        tone: CampusToastTone.warning,
      );
    }
    return null;
  }
  return reason;
}

class _AccountsTab extends ConsumerStatefulWidget {
  const _AccountsTab();

  @override
  ConsumerState<_AccountsTab> createState() => _AccountsTabState();
}

class _AccountsTabState extends ConsumerState<_AccountsTab> {
  final TextEditingController _search = TextEditingController();
  final TextEditingController _reason = TextEditingController();
  Timer? _debounce;
  List<ItAccount> _items = const <ItAccount>[];
  int _total = 0;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ref
          .read(itApiProvider)
          .accounts(
            q: _search.text.trim().isEmpty ? null : _search.text.trim(),
          );
      if (!mounted) return;
      setState(() {
        _items = page.items;
        _total = page.total;
      });
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _act(ItAccount account, ItAccountAction action) async {
    final reason = await _askReason(
      context,
      _reason,
      title: action.title,
      description: '${account.fullName}. ${_explain(action)}',
      verb: action.verb,
    );
    if (reason == null || !mounted) return;
    try {
      final password = await ref
          .read(itApiProvider)
          .act(account.id, action, reason);
      if (!mounted) return;
      if (password != null) {
        await showCredentialResultDialog(
          context,
          accountName: account.fullName,
          identifier: account.studentId ?? account.email ?? account.id,
          temporaryPassword: password,
        );
      } else {
        CampusToast.showIn(
          context,
          '${action.title}: done.',
          tone: CampusToastTone.success,
        );
      }
      await _load();
    } on ApiRequestError catch (error) {
      if (mounted) {
        CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
      }
    }
  }

  String _explain(ItAccountAction action) => switch (action) {
    ItAccountAction.disable =>
      'They are signed out everywhere and cannot sign in until turned back on.',
    ItAccountAction.enable => 'They can sign in again with their password.',
    ItAccountAction.signOut =>
      'Every phone and browser is signed out. The password stays the same.',
    ItAccountAction.resetPassword =>
      'A temporary password is shown once; they must choose a new one.',
  };

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: <Widget>[
          CampusTextField(
            controller: _search,
            label: 'Search',
            hint: 'Name, student number or email',
            prefixIcon: Icons.search,
            onChanged: (_) {
              _debounce?.cancel();
              _debounce = Timer(const Duration(milliseconds: 400), _load);
            },
          ),
          const SizedBox(height: 10),
          if (_error != null)
            AdminErrorState(message: _error!, onRetry: _load)
          else if (_loading && _items.isEmpty)
            const AdminLoading(label: 'Loading accounts…')
          else ...<Widget>[
            Text('$_total accounts', style: text.bodySmall),
            for (final account in _items)
              Container(
                key: ValueKey('it-account-${account.id}'),
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  border: Border.all(color: tokens.borderSubtle),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      account.isActive
                          ? account.fullName
                          : '${account.fullName} · DISABLED',
                      style: text.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '${_roles[account.role] ?? account.role}'
                      '${account.isItCoordinator ? ' · IT coordinator' : ''}'
                      '${account.studentId == null ? '' : ' · ${account.studentId}'}',
                      style: text.bodySmall,
                    ),
                    Text(
                      '${account.activeSessions} active session(s)'
                      '${account.lastActiveAt == null ? '' : ' · last active ${formatDateTime(account.lastActiveAt)}'}',
                      style: text.bodySmall?.copyWith(color: tokens.muted),
                    ),
                    const SizedBox(height: 8),
                    if (account.protected)
                      Text(
                        'Managed by a super admin',
                        style: text.labelSmall?.copyWith(color: tokens.muted),
                      )
                    else
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: <Widget>[
                          OutlinedButton(
                            onPressed: () => _act(
                              account,
                              account.isActive
                                  ? ItAccountAction.disable
                                  : ItAccountAction.enable,
                            ),
                            child: Text(
                              account.isActive ? 'Disable' : 'Turn on',
                            ),
                          ),
                          OutlinedButton(
                            onPressed: account.activeSessions == 0
                                ? null
                                : () => _act(account, ItAccountAction.signOut),
                            child: const Text('Sign out everywhere'),
                          ),
                          OutlinedButton(
                            onPressed: () =>
                                _act(account, ItAccountAction.resetPassword),
                            child: const Text('Temporary password'),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _SessionsTab extends ConsumerStatefulWidget {
  const _SessionsTab();

  @override
  ConsumerState<_SessionsTab> createState() => _SessionsTabState();
}

class _SessionsTabState extends ConsumerState<_SessionsTab> {
  final TextEditingController _search = TextEditingController();
  final TextEditingController _reason = TextEditingController();
  Timer? _debounce;
  List<ItSession> _items = const <ItSession>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    _reason.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ref
          .read(itApiProvider)
          .sessions(
            q: _search.text.trim().isEmpty ? null : _search.text.trim(),
          );
      if (mounted) setState(() => _items = page.items);
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _end(ItSession session) async {
    final reason = await _askReason(
      context,
      _reason,
      title: 'End this session',
      description:
          '${session.userName} is signed out on this one device. Their other '
          'devices stay signed in.',
      verb: 'End session',
    );
    if (reason == null || !mounted) return;
    try {
      await ref.read(itApiProvider).endSession(session.id, reason);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Session ended.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (mounted) {
        CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: <Widget>[
          CampusTextField(
            controller: _search,
            label: 'Search',
            hint: 'Name, student number or email',
            prefixIcon: Icons.search,
            onChanged: (_) {
              _debounce?.cancel();
              _debounce = Timer(const Duration(milliseconds: 400), _load);
            },
          ),
          const SizedBox(height: 10),
          if (_error != null)
            AdminErrorState(message: _error!, onRetry: _load)
          else if (_loading && _items.isEmpty)
            const AdminLoading(label: 'Loading sessions…')
          else
            for (final session in _items)
              Container(
                key: ValueKey('it-session-${session.id}'),
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  border: Border.all(color: tokens.borderSubtle),
                ),
                child: Row(
                  children: <Widget>[
                    Icon(
                      session.deviceKind == 'mobile'
                          ? Icons.smartphone
                          : Icons.computer,
                      color: tokens.maroon,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            session.current
                                ? '${session.userName} · this session'
                                : session.userName,
                            style: text.bodyMedium?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          Text(
                            '${_roles[session.userRole] ?? session.userRole}'
                            '${session.ipAddress == null ? '' : ' · ${session.ipAddress}'}',
                            style: text.bodySmall,
                          ),
                          Text(
                            'Signed in ${formatDateTime(session.createdAt)} · '
                            'refreshed ${formatDateTime(session.lastActiveAt)}',
                            style: text.bodySmall?.copyWith(
                              color: tokens.muted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (!session.current && !session.protected)
                      TextButton(
                        onPressed: () => _end(session),
                        child: const Text('End'),
                      ),
                  ],
                ),
              ),
        ],
      ),
    );
  }
}

class _DiagnosticsTab extends ConsumerStatefulWidget {
  const _DiagnosticsTab();

  @override
  ConsumerState<_DiagnosticsTab> createState() => _DiagnosticsTabState();
}

class _DiagnosticsTabState extends ConsumerState<_DiagnosticsTab> {
  ItDiagnosticsView? _data;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final data = await ref.read(itApiProvider).diagnostics();
      if (mounted) {
        setState(() {
          _data = data;
          _error = null;
        });
      }
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  @override
  Widget build(BuildContext context) {
    final data = _data;
    final text = Theme.of(context).textTheme;
    if (_error != null) {
      return AdminErrorState(message: _error!, onRetry: _load);
    }
    if (data == null) return const AdminLoading(label: 'Reading diagnostics…');
    final mail = data.mail;
    final storage = data.storage;
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: <Widget>[
          OpsHealthSection(diagnostics: data),
          const SizedBox(height: 14),
          const AdminSectionLabel('Background jobs'),
          for (final queue in data.queues)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    queue.label,
                    style: text.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    queue.available
                        ? 'Waiting ${queue.counts['waiting'] ?? 0} · running '
                              '${queue.counts['active'] ?? 0} · failed '
                              '${queue.counts['failed'] ?? 0}'
                        : 'Not reachable',
                    style: text.bodySmall,
                  ),
                  for (final failure in queue.failures)
                    Text(failure, style: text.labelSmall),
                ],
              ),
            ),
          const SizedBox(height: 14),
          const AdminSectionLabel('Email'),
          const SizedBox(height: 6),
          Text(
            mail['configured'] == true
                ? 'On (${mail['driver']}) · sent today ${mail['sentToday']} of '
                      '${mail['dailyCap']} · waiting ${mail['queued']} · failed '
                      'in 7 days ${mail['failedLast7Days']}'
                : 'Off: no email provider is set up.',
            style: text.bodySmall,
          ),
          const SizedBox(height: 14),
          const AdminSectionLabel('File storage'),
          const SizedBox(height: 6),
          Text(
            storage['writable'] == true
                ? 'Test write worked (${storage['latencyMs'] ?? 0} ms) · '
                      '${storage['driver'] == 's3' ? 'S3 bucket' : 'server disk'}'
                : 'Test write failed: ${storage['error'] ?? 'unknown error'}',
            style: text.bodySmall,
          ),
        ],
      ),
    );
  }
}
