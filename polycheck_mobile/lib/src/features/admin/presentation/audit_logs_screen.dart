import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/api/api_providers.dart';
import '../../../core/api/api_models.dart';
import '../../../core/models/api.dart';
import '../../../core/network/api_error.dart';
import '../../../core/theme/brand_theme.dart';
import '../../../core/utils/audit_activity.dart';
import '../../../core/utils/display_format.dart';
import '../../../core/widgets/page_parts.dart';
import '../../../core/widgets/list_controls.dart';
import '../../../core/widgets/paged_list.dart';
import '../../../core/widgets/campus_empty_state.dart';
import '../domain/admin_access.dart';
import '../domain/ledger_banner.dart';
import 'widgets/admin_common.dart';
import 'widgets/audit_entry_sheet.dart';

class AuditLogsScreen extends ConsumerStatefulWidget {
  const AuditLogsScreen({super.key});

  @override
  ConsumerState<AuditLogsScreen> createState() => _AuditLogsScreenState();
}

class _AuditLogsScreenState extends ConsumerState<AuditLogsScreen> {
  final _search = TextEditingController();
  Timer? _debounce;
  AuditLogPage? _page;
  AuditOutcome? _outcome;
  String _query = '';
  String _category = '';
  String _role = '';
  String _from = '';
  String _to = '';
  String _highlight = '';
  bool _routine = false;
  int _pageNumber = 1;
  bool _loading = true;
  String? _error;
  LedgerVerifyState _ledger = const LedgerVerifyState.idle();
  int _requestId = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _load();
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final requestId = ++_requestId;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await ref
          .read(auditApiProvider)
          .getAuditLogs(
            AuditLogFilters(
              page: _pageNumber,
              pageSize: 25,
              search: _query.isEmpty ? null : _query,
              outcome: _outcome?.wire,
              startDate: _from.isEmpty ? null : _from,
              endDate: _to.isEmpty ? null : _to,
              category: _category.isEmpty ? null : _category,
              actorRole: _role.isEmpty ? null : _role,
              highlight: _highlight.isEmpty ? null : _highlight,
              includeRoutine: _routine,
            ),
          );
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _page = page;
        _loading = false;
      });
    } catch (error) {
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _loading = false;
        _error = error is ApiRequestError ? error.message : '$error';
      });
    }
  }

  /// Any change to what is listed starts again from the first page.
  void _change(VoidCallback change) {
    setState(() {
      change();
      _pageNumber = 1;
    });
    _load();
  }

  void _onSearchChanged(String value) {
    setState(() => _query = value);
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 350), () {
      if (mounted) _change(() {});
    });
  }

  List<ListFilter> _filters() => [
    ListFilter(
      id: 'category',
      label: 'Type',
      allLabel: 'All activity',
      value: _category,
      options: [
        for (final category in auditCategories)
          ListOption(category.key, category.label),
      ],
      onChanged: (value) => _change(() => _category = value),
    ),
    ListFilter(
      id: 'outcome',
      label: 'Result',
      allLabel: 'Any result',
      value: _outcome?.wire ?? '',
      options: [
        for (final outcome in AuditOutcome.values)
          ListOption(outcome.wire, _outcomeLabel(outcome)),
      ],
      onChanged: (value) => _change(
        () => _outcome = AuditOutcome.values
            .where((outcome) => outcome.wire == value)
            .firstOrNull,
      ),
    ),
    ListFilter(
      id: 'role',
      label: 'Who did it',
      allLabel: 'Anyone',
      value: _role,
      options: const [
        ListOption('student', 'Student'),
        ListOption('teacher', 'Professor'),
        ListOption('super_admin', 'Administrator'),
      ],
      onChanged: (value) => _change(() => _role = value),
    ),
    dateFilter(
      context,
      from: _from,
      to: _to,
      onChanged: (from, to) => _change(() {
        _from = from;
        _to = to;
      }),
    ),
  ];

  Future<void> _verifyLedger() async {
    setState(() => _ledger = const LedgerVerifyState.busy());
    try {
      final result = await ref.read(auditApiProvider).verifyLedger();
      if (!mounted) return;
      setState(() => _ledger = LedgerVerifyState.done(result));
    } catch (error) {
      if (!mounted) return;
      setState(
        () => _ledger = LedgerVerifyState.failed(
          error is ApiRequestError ? error.message : '$error',
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final banner = ledgerBannerFor(_ledger);
    final page = _page;
    return AdminScaffold(
      title: 'Audit log',
      subtitle: 'What people are doing',
      section: AdminSection.auditLogs,
      actions: <Widget>[
        IconButton(
          tooltip: 'Verify ledger integrity',
          onPressed: _ledger.isBusy ? null : _verifyLedger,
          icon: const Icon(Icons.verified_user_outlined),
        ),
        IconButton(
          tooltip: 'Refresh audit log',
          onPressed: _loading ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
      ],
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: <Widget>[
          if (banner != null) ...<Widget>[
            _LedgerBannerView(banner: banner),
            const SizedBox(height: 12),
          ],
          StatusTabs(
            value: _highlight,
            onChanged: (value) => _change(() => _highlight = value),
            tabs: [
              const StatusTab('', 'All activity'),
              StatusTab(
                'flagged',
                'Highlighted',
                page?.criticalCount == null
                    ? null
                    : page!.criticalCount! + (page.reviewCount ?? 0),
              ),
              StatusTab('critical', 'Rules broken', page?.criticalCount),
            ],
          ),
          const SizedBox(height: 10),
          ListControls(
            query: _query,
            searchHint: 'Name of the person who did it',
            onQueryChanged: _onSearchChanged,
            filters: _filters,
            onClear: () => _change(() {
              _query = '';
              _category = '';
              _outcome = null;
              _role = '';
              _from = '';
              _to = '';
              _highlight = '';
            }),
          ),
          SwitchListTile.adaptive(
            key: const ValueKey<String>('audit-include-routine'),
            contentPadding: EdgeInsets.zero,
            dense: true,
            value: _routine,
            title: const Text('Include routine activity'),
            subtitle: const Text(
              'Sign-ins, student check-ins and the assistant',
            ),
            onChanged: (value) => _change(() => _routine = value),
          ),
          const SizedBox(height: 6),
          if (_loading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 40),
              child: AdminLoading(label: 'Loading audit log…'),
            )
          else if (_error != null)
            AdminErrorState(message: _error!, onRetry: _load)
          else if (page == null || page.items.isEmpty)
            const CampusEmptyState(
              icon: Icons.history,
              title: 'Nothing to show',
              message: 'No activity matches these filters.',
            )
          else ...<Widget>[
            for (var index = 0; index < page.items.length; index += 1) ...[
              // A heading wherever the day changes.
              if (index == 0 ||
                  formatDisplayDate(page.items[index].createdAt) !=
                      formatDisplayDate(page.items[index - 1].createdAt))
                Padding(
                  padding: const EdgeInsets.only(top: 4, bottom: 8),
                  child: PartHeading(
                    formatDisplayDate(page.items[index].createdAt),
                  ),
                ),
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: _AuditRow(entry: page.items[index]),
              ),
            ],
            Row(
              children: <Widget>[
                OutlinedButton(
                  onPressed: page.page > 1 && !_loading
                      ? () {
                          setState(() => _pageNumber -= 1);
                          _load();
                        }
                      : null,
                  child: const Text('Previous'),
                ),
                const SizedBox(width: 8),
                Text(
                  'Page ${page.page} of ${page.totalPages < 1 ? 1 : page.totalPages}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const Spacer(),
                OutlinedButton(
                  onPressed: page.page < page.totalPages && !_loading
                      ? () {
                          setState(() => _pageNumber += 1);
                          _load();
                        }
                      : null,
                  child: const Text('Next'),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

String _outcomeLabel(AuditOutcome outcome) => switch (outcome) {
  AuditOutcome.initiated => 'Unfinished',
  AuditOutcome.succeeded => 'Succeeded',
  AuditOutcome.failed => 'Refused',
};

const Map<String, String> _roleLabels = {
  'student': 'Student',
  'teacher': 'Professor',
  'super_admin': 'Administrator',
  'system': 'System',
};

class _LedgerBannerView extends StatelessWidget {
  const _LedgerBannerView({required this.banner});

  final LedgerBanner banner;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final (background, border, foreground, icon) = switch (banner.tone) {
      LedgerBannerTone.busy => (
        tokens.campus,
        tokens.borderSubtle,
        tokens.onSurface,
        Icons.hourglass_top,
      ),
      LedgerBannerTone.verified => (
        tokens.gold.withValues(alpha: 0.18),
        tokens.gold,
        tokens.deepMaroon,
        Icons.verified_outlined,
      ),
      LedgerBannerTone.insufficient => (
        tokens.surface,
        tokens.gold,
        tokens.deepMaroon,
        Icons.warning_amber_rounded,
      ),
      LedgerBannerTone.broken || LedgerBannerTone.error => (
        tokens.deepMaroon,
        tokens.deepMaroon,
        Colors.white,
        Icons.link_off,
      ),
    };
    return Container(
      decoration: BoxDecoration(
        color: background,
        border: Border.all(color: border),
      ),
      padding: const EdgeInsets.all(12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(icon, size: 20, color: foreground),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  banner.title,
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: foreground,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if (banner.detail != null)
                  Text(
                    banner.detail!,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: foreground,
                      height: 1.4,
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// One entry: who, when, what happened and to what. Broken rules and changes made by hand
/// carry a colored edge and say why.
class _AuditRow extends StatelessWidget {
  const _AuditRow({required this.entry});

  final AuditLogEntry entry;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final critical = entry.severity == 'critical';
    final review = entry.severity == 'review';
    const alarm = Color(0xFFB91C1C);
    final edge = critical
        ? alarm
        : review
        ? tokens.gold
        : tokens.borderSubtle;
    // Only the administrator's own screens can be opened from here.
    final section = RegExp(
      r'^/faculty/sections/([^/?]+)$',
    ).firstMatch(entry.href ?? '')?.group(1);
    void openSection() => context.push('/admin/sections/$section');
    // Tap the row to inspect the full record; Open (below) navigates. The two
    // never share a tap: the Open button wins the gesture inside the row.
    return Semantics(
      button: true,
      label:
          'Inspect: ${entry.summary ?? describeAuditAction(entry.action)}, '
          'by ${entry.actorName}',
      child: InkWell(
        key: ValueKey('audit-row-${entry.id}'),
        onTap: () => showAuditEntrySheet(
          context,
          entry,
          onOpen: section == null ? null : openSection,
        ),
        child: Container(
          decoration: BoxDecoration(
            color: critical ? alarm.withValues(alpha: 0.06) : tokens.surface,
            border: Border(
              left: BorderSide(color: edge, width: critical || review ? 4 : 1),
              top: BorderSide(color: tokens.borderSubtle),
              right: BorderSide(color: tokens.borderSubtle),
              bottom: BorderSide(color: tokens.borderSubtle),
            ),
          ),
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              if (entry.flag != null) ...<Widget>[
                Container(
                  color: critical ? alarm : tokens.gold,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  child: Text(
                    '${critical ? 'Rule broken' : 'Review'}: ${entry.flag}',
                    style: text.labelSmall?.copyWith(
                      color: critical ? Colors.white : tokens.deepMaroon,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const SizedBox(height: 6),
              ],
              Text(
                entry.summary ?? describeAuditAction(entry.action),
                style: text.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
              ),
              if (entry.context != null)
                Text(entry.context!, style: text.bodySmall),
              if (entry.detail != null)
                Text(
                  entry.detail!,
                  style: text.bodySmall?.copyWith(color: tokens.muted),
                ),
              const SizedBox(height: 6),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: <Widget>[
                  Expanded(
                    child: Text(
                      '${entry.actorName.isEmpty ? 'Unknown account' : entry.actorName}'
                      ' · ${_roleLabels[entry.actorRole] ?? entry.actorRole}'
                      ' · ${formatTimeOfDay(entry.createdAt)}',
                      style: text.bodySmall?.copyWith(color: tokens.muted),
                    ),
                  ),
                  if (entry.outcome != AuditOutcome.succeeded)
                    AdminStatusChip(
                      label: _outcomeLabel(entry.outcome),
                      active: false,
                      positive: entry.outcome != AuditOutcome.failed,
                    ),
                  if (section != null)
                    TextButton(
                      onPressed: openSection,
                      child: const Text('Open'),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
