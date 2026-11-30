import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/polycheck_core.dart';
import '../data/faculty_logic.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/review_filters.dart';

/// Teacher excuse queue with evidence preview and approve/reject decisions.
class FacultyExcusesScreen extends ConsumerStatefulWidget {
  const FacultyExcusesScreen({super.key});

  @override
  ConsumerState<FacultyExcusesScreen> createState() =>
      _FacultyExcusesScreenState();
}

class _FacultyExcusesScreenState extends ConsumerState<FacultyExcusesScreen> {
  late final PagedListController<AttendanceRecord> _list =
      PagedListController<AttendanceRecord>(
        fetch: (query) =>
            ref.read(attendanceApiProvider).getExcusePage(reviewRequest(query)),
        failureMessage: 'Unable to load excuses.',
      )..addListener(_redraw);
  List<Section> _sections = const <Section>[];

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
    await Future.wait<void>(<Future<void>>[_list.reload(), _loadSections()]);
  }

  /// Names for the sections behind the requests. The queue still works without them.
  Future<void> _loadSections() async {
    try {
      final sections = await ref.read(sectionsApiProvider).getSections();
      if (!mounted) return;
      setState(() => _sections = sections);
    } on Object catch (_) {
      return;
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final sectionsById = <String, Section>{
      for (final section in _sections) section.id: section,
    };
    final query = _list.query;
    final data = _list.data;
    final filtered = _list.items;
    final resolvedTab = query.state == 'resolved';
    final pending = _list.count('pending');
    final resolved = _list.count('resolved');
    final filtering =
        query.q.isNotEmpty ||
        reviewFilters(context, _list).any((filter) => filter.isActive);

    return FacultyScaffold(
      title: 'Excuses',
      subtitle: data == null
          ? 'Requests to excuse an absence or a late mark'
          : '$pending pending · $resolved resolved',
      body: _list.loading
          ? const FacultyLoading(label: 'Loading excuse requests.')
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
                    searchHint: 'Student or section',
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
                            for (final reason in ExcuseReason.values)
                              ListOption(
                                reason.wire,
                                excuseReasonLabel(reason),
                              ),
                          ],
                          onChanged: (value) =>
                              _list.apply(_list.query.copyWith(reason: value)),
                        ),
                        ListFilter(
                          id: 'evidence',
                          label: 'Evidence',
                          allLabel: 'With or without',
                          value: _list.query.evidence,
                          options: const [
                            ListOption('with', 'With a photo'),
                            ListOption('without', 'Without a photo'),
                          ],
                          onChanged: (value) => _list.apply(
                            _list.query.copyWith(evidence: value),
                          ),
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
                  if (filtered.isEmpty && filtering)
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: 24),
                      child: Text(
                        'No request matches these filters.',
                        textAlign: TextAlign.center,
                      ),
                    )
                  else if (filtered.isEmpty)
                    FacultyEmptyState(
                      icon: Icons.event_note_outlined,
                      title: resolvedTab
                          ? 'No resolved excuses'
                          : 'No pending excuses',
                      message:
                          'Students can request an excuse for absent or late '
                          'records; decisions notify them immediately.',
                    )
                  else
                    for (final record in filtered)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: CampusCard(
                          onTap: () => _openDetail(record, sectionsById),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Icon(
                                Icons.event_note_outlined,
                                size: 18,
                                color:
                                    record.excuseStatus == ExcuseStatus.approved
                                    ? tokens.maroon
                                    : tokens.muted,
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      record.studentName,
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodyMedium
                                          ?.copyWith(
                                            fontWeight: FontWeight.w600,
                                          ),
                                    ),
                                    Text(
                                      _sectionLabel(
                                        record.sectionId,
                                        sectionsById,
                                      ),
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodySmall
                                          ?.copyWith(color: tokens.muted),
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      '${excuseReasonLabel(record.excuseReason)} · '
                                      '${record.status.wire.toUpperCase()} record',
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodySmall
                                          ?.copyWith(
                                            color: tokens.isDark
                                                ? tokens.gold
                                                : tokens.maroon,
                                            fontWeight: FontWeight.w600,
                                          ),
                                    ),
                                    if ((record.excuseDescription ?? '')
                                        .trim()
                                        .isNotEmpty) ...[
                                      const SizedBox(height: 2),
                                      Text(
                                        record.excuseDescription!,
                                        maxLines: 2,
                                        overflow: TextOverflow.ellipsis,
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall
                                            ?.copyWith(color: tokens.muted),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                              const SizedBox(width: 8),
                              FacultyPill(
                                label:
                                    excuseStatusLabels[record.excuseStatus] ??
                                    'Pending',
                                background:
                                    record.excuseStatus == ExcuseStatus.approved
                                    ? tokens.gold
                                    : tokens.campus,
                                foreground:
                                    record.excuseStatus == ExcuseStatus.approved
                                    ? tokens.deepMaroon
                                    : tokens.onSurface,
                                border:
                                    record.excuseStatus == ExcuseStatus.approved
                                    ? tokens.gold
                                    : tokens.borderSubtle,
                              ),
                            ],
                          ),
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

  String _sectionLabel(String sectionId, Map<String, Section> byId) {
    final section = byId[sectionId];
    if (section == null) return sectionId;
    return '${formatSectionHeading(section: section.section, course: section.course)} · ${section.room}';
  }

  Future<void> _openDetail(
    AttendanceRecord record,
    Map<String, Section> sectionsById,
  ) async {
    final decided = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: BrandTheme.of(context).surface,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero),
      builder: (sheetContext) => SizedBox(
        height: MediaQuery.sizeOf(sheetContext).height * 0.88,
        child: _ExcuseDetailSheet(
          record: record,
          sectionLabel: _sectionLabel(record.sectionId, sectionsById),
        ),
      ),
    );
    if (decided == true) await _load();
  }
}

class _ExcuseDetailSheet extends ConsumerStatefulWidget {
  const _ExcuseDetailSheet({required this.record, required this.sectionLabel});

  final AttendanceRecord record;
  final String sectionLabel;

  @override
  ConsumerState<_ExcuseDetailSheet> createState() => _ExcuseDetailSheetState();
}

class _ExcuseDetailSheetState extends ConsumerState<_ExcuseDetailSheet> {
  final TextEditingController _note = TextEditingController();
  bool _submitting = false;
  String? _error;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _decide(ExcuseDecision decision) async {
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      await ref
          .read(attendanceApiProvider)
          .decideExcuse(
            widget.record.id,
            decision: decision,
            note: _note.text.trim().isEmpty ? null : _note.text.trim(),
          );
      if (!mounted) return;
      CampusToast.showIn(
        context,
        decision == ExcuseDecision.approve
            ? 'Excuse approved for ${widget.record.studentName}.'
            : 'Excuse rejected for ${widget.record.studentName}.',
        tone: CampusToastTone.success,
      );
      Navigator.of(context).pop(true);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final record = widget.record;
    final pending =
        record.excuseStatus == ExcuseStatus.requested ||
        (record.excuseStatus == null && record.excuseReason != null);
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
                      pending ? 'Review excuse' : 'Excuse record',
                      style: Theme.of(context).textTheme.titleMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '${record.studentName} · ${widget.sectionLabel}',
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
            padding: EdgeInsets.fromLTRB(
              16,
              16,
              16,
              16 + MediaQuery.viewInsetsOf(context).bottom,
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                CampusCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          CampusStatusBadge(status: record.status),
                          const SizedBox(width: 8),
                          FacultyPill(
                            label: excuseReasonLabel(record.excuseReason),
                          ),
                          const SizedBox(width: 8),
                          FacultyPill(
                            label:
                                excuseStatusLabels[record.excuseStatus] ??
                                'Pending',
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text(
                        'Session record: ${formatDateTimeLabel(record.timestamp)}',
                        style: Theme.of(
                          context,
                        ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                      ),
                      if ((record.excuseDescription ?? '').trim().isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 8),
                          child: Text(record.excuseDescription!),
                        ),
                      if (record.excuseReviewedBy != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(
                            'Reviewed ${formatDateTimeLabel(record.excuseReviewedAt)}'
                            '${record.excuseReviewNote == null ? '' : ' · ${record.excuseReviewNote}'}',
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.muted),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 12),
                FacultySectionTitle(title: 'Evidence'),
                _ExcuseEvidence(path: record.excuseEvidencePath),
                if (pending) ...[
                  const SizedBox(height: 14),
                  CampusTextField(
                    controller: _note,
                    label: 'Decision note (optional)',
                    hint: 'Explain the decision for the student.',
                    maxLines: 3,
                    minLines: 2,
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 8),
                    Text(
                      _error!,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: Theme.of(context).colorScheme.error,
                      ),
                    ),
                  ],
                  const SizedBox(height: 14),
                  CampusButton(
                    label: 'Approve excuse',
                    icon: Icons.check,
                    loading: _submitting,
                    onPressed: _submitting
                        ? null
                        : () => _decide(ExcuseDecision.approve),
                  ),
                  const SizedBox(height: 8),
                  CampusButton(
                    label: 'Reject excuse',
                    variant: CampusButtonVariant.destructive,
                    icon: Icons.close,
                    loading: _submitting,
                    onPressed: _submitting
                        ? null
                        : () => _decide(ExcuseDecision.reject),
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _ExcuseEvidence extends ConsumerStatefulWidget {
  const _ExcuseEvidence({required this.path});

  final String? path;

  @override
  ConsumerState<_ExcuseEvidence> createState() => _ExcuseEvidenceState();
}

class _ExcuseEvidenceState extends ConsumerState<_ExcuseEvidence> {
  Future<Uint8List?>? _future;

  @override
  void initState() {
    super.initState();
    _future = _load();
  }

  Future<Uint8List?> _load() async {
    final raw = widget.path?.trim();
    if (raw == null || raw.isEmpty || raw.startsWith('s3://')) return null;
    final String target;
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      target = raw;
    } else {
      final base = Uri.tryParse(ApiConfig.baseUrl);
      if (base == null) return null;
      target = base
          .replace(
            path: raw.startsWith('/') ? raw : '/$raw',
            query: null,
            fragment: null,
          )
          .toString();
    }
    final response = await ref
        .read(dioProvider)
        .get<List<int>>(
          target,
          options: Options(responseType: ResponseType.bytes),
        );
    final data = response.data;
    return data == null ? null : Uint8List.fromList(data);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    if (widget.path == null || widget.path!.trim().isEmpty) {
      return Text(
        'No evidence attached.',
        style: Theme.of(
          context,
        ).textTheme.bodySmall?.copyWith(color: tokens.muted),
      );
    }
    if (widget.path!.startsWith('s3://')) {
      return Text(
        'Evidence is stored in object storage and cannot be previewed here.',
        style: Theme.of(
          context,
        ).textTheme.bodySmall?.copyWith(color: tokens.muted),
      );
    }
    return FutureBuilder<Uint8List?>(
      future: _future,
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const Padding(
            padding: EdgeInsets.symmetric(vertical: 16),
            child: CampusLoading(label: 'Loading evidence.', compact: true),
          );
        }
        final bytes = snapshot.data;
        if (bytes == null || bytes.isEmpty) {
          return Text(
            'Evidence is attached but cannot be previewed.',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted),
          );
        }
        return ClipRRect(
          borderRadius: BorderRadius.zero,
          child: Image.memory(
            bytes,
            fit: BoxFit.contain,
            errorBuilder: (context, error, stackTrace) => Text(
              'Evidence is attached but cannot be previewed.',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.muted),
            ),
          ),
        );
      },
    );
  }
}
