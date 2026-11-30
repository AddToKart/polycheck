/// Parts for lists the server filters and pages: the controller, status tabs, the date filter
/// choices and the class filters. The same rules are on the website (`lib/list-filters.ts`).
library;

import 'dart:async';

import 'package:flutter/material.dart';

import '../models/list_filters.dart';
import '../network/api_error.dart';
import '../theme/brand_theme.dart';
import '../utils/calendar_utils.dart';
import '../utils/display_format.dart';
import '../utils/term.dart';
import 'list_controls.dart';

/// Holds what a paged list asks for and what came back. A late reply never replaces a newer one.
class PagedListController<T> extends ChangeNotifier {
  PagedListController({
    required this.fetch,
    this.query = const ListPageQuery(),
    this.failureMessage = 'The list could not load.',
  });

  final Future<FilteredPage<T>> Function(ListPageQuery query) fetch;
  final String failureMessage;

  ListPageQuery query;
  FilteredPage<T>? data;
  String? error;
  bool busy = false;

  int _request = 0;
  Timer? _typing;
  bool _disposed = false;

  /// True until the first reply, good or bad.
  bool get loading => data == null && error == null;

  List<T> get items => data?.items ?? <T>[];
  ListFacets get facets => data?.facets ?? const ListFacets();
  int count(String status) => data?.statusCounts[status] ?? 0;

  /// Asks again with a new query. Typing waits for a short pause first.
  void apply(ListPageQuery next, {bool typing = false}) {
    query = next;
    _typing?.cancel();
    if (typing) {
      _notify();
      _typing = Timer(const Duration(milliseconds: 300), () => reload());
    } else {
      unawaited(reload());
    }
  }

  Future<void> reload() async {
    final request = ++_request;
    busy = true;
    _notify();
    try {
      final page = await fetch(query);
      if (request != _request) return;
      data = page;
      error = null;
    } on ApiRequestError catch (cause) {
      if (request != _request) return;
      error = cause.message;
    } on Object catch (cause) {
      if (request != _request) return;
      error = '$failureMessage $cause';
    }
    busy = false;
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _typing?.cancel();
    super.dispose();
  }
}

/// The page numbers under a server-paged list.
ListPage<T> serverPage<T>(FilteredPage<T> page) => ListPage<T>.server(
  page.items,
  page: page.page,
  size: page.pageSize,
  total: page.total,
  pages: page.totalPages,
);

class StatusTab {
  const StatusTab(this.value, this.label, [this.count]);

  final String value;
  final String label;
  final int? count;
}

/// One line of status tabs with counts. It scrolls sideways, and fades to show that it does.
class StatusTabs extends StatelessWidget {
  const StatusTabs({
    super.key,
    required this.tabs,
    required this.value,
    required this.onChanged,
  });

  final List<StatusTab> tabs;
  final String value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final accent = tokens.isDark ? tokens.gold : tokens.maroon;
    final style = Theme.of(context).textTheme.labelLarge;
    return DecoratedBox(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: ShaderMask(
        blendMode: BlendMode.dstIn,
        shaderCallback: (bounds) => const LinearGradient(
          colors: [Colors.black, Colors.black, Colors.transparent],
          stops: [0, 0.92, 1],
        ).createShader(bounds),
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.only(right: 24),
          child: Row(
            children: [
              for (final tab in tabs)
                Semantics(
                  button: true,
                  selected: tab.value == value,
                  child: InkWell(
                    key: ValueKey<String>('status-tab-${tab.value}'),
                    onTap: () => onChanged(tab.value),
                    child: Container(
                      constraints: const BoxConstraints(minHeight: 44),
                      alignment: Alignment.center,
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      decoration: BoxDecoration(
                        border: Border(
                          bottom: BorderSide(
                            width: 2,
                            color: tab.value == value
                                ? accent
                                : Colors.transparent,
                          ),
                        ),
                      ),
                      child: Text(
                        tab.count == null
                            ? tab.label
                            : '${tab.label}  ${tab.count}',
                        style: style?.copyWith(
                          color: tab.value == value ? accent : tokens.muted,
                          fontWeight: tab.value == value
                              ? FontWeight.w700
                              : FontWeight.w500,
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// The value of the "Choose dates" entry in the date filter.
const String customDateChoice = 'custom';

({String from, String to}) datePresetRange(String preset, [DateTime? now]) {
  final today = formatCampusDate(now ?? DateTime.now());
  if (preset == 'today') return (from: today, to: today);
  final day = DateTime.parse('${today}T00:00:00Z');
  String iso(DateTime date) => date.toIso8601String().substring(0, 10);
  if (preset == 'last7' || preset == 'last30') {
    final days = preset == 'last7' ? 7 : 30;
    return (from: iso(day.subtract(Duration(days: days - 1))), to: today);
  }
  if (preset == 'week') {
    final monday = day.subtract(Duration(days: day.weekday - 1));
    return (from: iso(monday), to: iso(monday.add(const Duration(days: 6))));
  }
  if (preset == 'month') {
    return (
      from: iso(DateTime.utc(day.year, day.month, 1)),
      to: iso(DateTime.utc(day.year, day.month + 1, 0)),
    );
  }
  return (from: '', to: '');
}

String datePresetOf(
  String from,
  String to, {
  DateTime? now,
  bool recentDays = false,
}) {
  if (from.isEmpty && to.isEmpty) return '';
  for (final preset in [
    'today',
    'week',
    'month',
    if (recentDays) ...['last7', 'last30'],
  ]) {
    final range = datePresetRange(preset, now);
    if (range.from == from && range.to == to) return preset;
  }
  return customDateChoice;
}

/// "Date": all dates, today, this week, this month, or dates picked on a calendar.
ListFilter dateFilter(
  BuildContext context, {
  required String from,
  required String to,
  required void Function(String from, String to) onChanged,
  bool recentDays = false,
}) {
  final preset = datePresetOf(from, to, recentDays: recentDays);
  return ListFilter(
    id: 'date',
    label: 'Date',
    allLabel: 'All dates',
    value: preset,
    options: [
      const ListOption('today', 'Today'),
      const ListOption('week', 'This week'),
      const ListOption('month', 'This month'),
      if (recentDays) ...const [
        ListOption('last7', 'Last 7 days'),
        ListOption('last30', 'Last 30 days'),
      ],
      ListOption(
        customDateChoice,
        preset == customDateChoice
            ? '${from.isEmpty ? 'Start' : formatDisplayDate(from, weekday: false)}'
                  ' to ${to.isEmpty ? 'today' : formatDisplayDate(to, weekday: false)}'
            : 'Choose dates…',
      ),
    ],
    onChanged: (choice) async {
      if (choice != customDateChoice) {
        final range = datePresetRange(choice);
        onChanged(range.from, range.to);
        return;
      }
      final now = DateTime.now();
      final picked = await showDateRangePicker(
        context: context,
        firstDate: DateTime(now.year - 3),
        lastDate: DateTime(now.year + 1),
      );
      if (picked == null) return;
      String iso(DateTime date) => date.toIso8601String().substring(0, 10);
      onChanged(iso(picked.start), iso(picked.end));
    },
  );
}

/// The term filter. Lists that start on the current term send `current` for an empty value;
/// review queues start on every term, so waiting work is never hidden.
ListFilter termFilter({
  required List<Term> terms,
  required String? currentTermKey,
  required String value,
  required bool startsOnCurrent,
  required ValueChanged<String> onChanged,
}) {
  Term? current;
  for (final term in terms) {
    if (term.key == currentTermKey) current = term;
  }
  final onCurrent = startsOnCurrent && current != null;
  return ListFilter(
    id: 'term',
    label: 'Term',
    allLabel: onCurrent ? 'Current: ${current.label}' : 'All terms',
    value: value,
    options: [
      for (final term in terms)
        if (!onCurrent || term.key != currentTermKey)
          ListOption(term.key, term.label),
      if (onCurrent) const ListOption('all', 'All terms'),
    ],
    onChanged: onChanged,
  );
}

/// The term a list is showing, for narrowing the section choices. Null means every term.
String? shownTermKey(String value, String? currentTermKey, String sectionId) {
  if (value == 'all') return null;
  if (value.isNotEmpty) return value;
  return sectionId.isEmpty ? currentTermKey : null;
}

/// A drop-down over server-provided choices.
ListFilter facetFilter({
  required String id,
  required String label,
  required String allLabel,
  required String value,
  required List<FacetOption> choices,
  required ValueChanged<String> onChanged,
}) => ListFilter(
  id: id,
  label: label,
  allLabel: allLabel,
  value: value,
  options: [
    for (final choice in choices) ListOption(choice.value, choice.label),
  ],
  onChanged: onChanged,
);
