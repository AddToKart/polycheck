import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import '../data/faculty_logic.dart';
import 'widgets/faculty_shell.dart';

/// Deterministic at-risk oversight + CHED CMO No. 40 referral workflow.
class FacultyAtRiskScreen extends ConsumerStatefulWidget {
  const FacultyAtRiskScreen({super.key});

  @override
  ConsumerState<FacultyAtRiskScreen> createState() =>
      _FacultyAtRiskScreenState();
}

class _FacultyAtRiskScreenState extends ConsumerState<FacultyAtRiskScreen> {
  bool _referralsTab = false;

  // The server searches, filters, counts and pages the list, so nobody past the first
  // fifty students is missed.
  late final PagedListController<StudentAtRisk> _list =
      PagedListController<StudentAtRisk>(
        fetch: (query) => ref
            .read(attendanceApiProvider)
            .getAtRiskPage(
              query.copyWith(
                term: query.term.isEmpty ? 'current' : query.term,
                page: query.page,
              ),
            ),
        failureMessage: 'Unable to load at-risk students.',
      )..addListener(_redraw);
  List<AtRiskReferral> _referrals = const <AtRiskReferral>[];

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
    // Called from a pull-to-refresh, the initial frame, AND from the referral
    // flow after awaits — that last path can land post-unmount (DD-F10).
    if (!mounted) return;
    await Future.wait<void>(<Future<void>>[_list.reload(), _loadReferrals()]);
  }

  Future<void> _loadReferrals() async {
    try {
      final referrals = await ref
          .read(attendanceApiProvider)
          .getAtRiskReferrals();
      if (!mounted) return;
      setState(() => _referrals = referrals);
    } on Object catch (_) {
      // The oversight list is still useful without the referrals tab.
    }
  }

  List<ListFilter> _filters() {
    final query = _list.query;
    final facets = _list.facets;
    final term = shownTermKey(
      query.term,
      facets.currentTermKey,
      query.sectionId,
    );
    return [
      termFilter(
        terms: facets.terms,
        currentTermKey: facets.currentTermKey,
        value: query.term,
        startsOnCurrent: true,
        onChanged: (value) =>
            _list.apply(_list.query.copyWith(term: value, sectionId: '')),
      ),
      facetFilter(
        id: 'section',
        label: 'Section',
        allLabel: 'All sections',
        value: query.sectionId,
        choices: facets.sectionChoices(
          termKey: term,
          course: query.course,
          subjectId: query.subjectId,
          professorId: query.professorId,
        ),
        onChanged: (value) =>
            _list.apply(_list.query.copyWith(sectionId: value)),
      ),
      facetFilter(
        id: 'subject',
        label: 'Subject',
        allLabel: 'All subjects',
        value: query.subjectId,
        choices: facets.subjects,
        onChanged: (value) =>
            _list.apply(_list.query.copyWith(subjectId: value, sectionId: '')),
      ),
      facetFilter(
        id: 'course',
        label: 'Course',
        allLabel: 'All courses',
        value: query.course,
        choices: facets.courses,
        onChanged: (value) =>
            _list.apply(_list.query.copyWith(course: value, sectionId: '')),
      ),
      if (facets.professors.length > 1)
        facetFilter(
          id: 'professor',
          label: 'Professor',
          allLabel: 'All professors',
          value: query.professorId,
          choices: facets.professors,
          onChanged: (value) => _list.apply(
            _list.query.copyWith(professorId: value, sectionId: ''),
          ),
        ),
    ];
  }

  bool get _canTransition {
    final session = ref.read(sessionProvider);
    return session.isSuperAdmin || session.isDepartmentHead;
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final query = _list.query;
    final data = _list.data;
    final rows = _list.items;
    final below = _list.count('below_threshold');
    final tracked = _list.count('all');
    final filtering =
        query.q.isNotEmpty || _filters().any((filter) => filter.isActive);

    return FacultyScaffold(
      title: 'At-risk students',
      subtitle: data == null
          ? 'Students falling behind'
          : '$below below the threshold · $tracked tracked',
      body: _list.loading
          ? const FacultyLoading(label: 'Evaluating attendance.')
          : _list.error != null && data == null
          ? FacultyError(message: _list.error!, onRetry: _load)
          : FacultyPageBody(
              refresh: _load,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  FacultyTabs(
                    labels: [
                      'Oversight list ($tracked)',
                      'Referrals (${_referrals.length})',
                    ],
                    selectedIndex: _referralsTab ? 1 : 0,
                    onSelected: (index) =>
                        setState(() => _referralsTab = index == 1),
                  ),
                  const SizedBox(height: 10),
                  if (!_referralsTab) ...[
                    StatusTabs(
                      value: query.status,
                      onChanged: (value) =>
                          _list.apply(query.copyWith(status: value)),
                      tabs: [
                        StatusTab('', 'All', tracked),
                        StatusTab('below_threshold', 'Below', below),
                        StatusTab('at_risk', 'At risk', _list.count('at_risk')),
                        StatusTab(
                          'on_track',
                          'On track',
                          _list.count('on_track'),
                        ),
                        StatusTab(
                          'insufficient_data',
                          'Not enough data',
                          _list.count('insufficient_data'),
                        ),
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
                      filters: _filters,
                      sort: query.sort,
                      sortOptions: const [
                        ListOption('', 'Most at risk first'),
                        ListOption('name', 'Student (A to Z)'),
                        ListOption('rate', 'Lowest attendance first'),
                      ],
                      onSortChanged: (value) =>
                          _list.apply(_list.query.copyWith(sort: value)),
                      onClear: () => _list.apply(const ListPageQuery()),
                    ),
                    const SizedBox(height: 10),
                    if (_list.error != null) ...[
                      FacultyError(message: _list.error!, onRetry: _load),
                      const SizedBox(height: 10),
                    ],
                    ExpansionTile(
                      tilePadding: EdgeInsets.zero,
                      title: Text(
                        'How the rate is counted',
                        style: Theme.of(context).textTheme.labelLarge,
                      ),
                      children: [
                        Text(
                          'Rates count present + late over present + late + '
                          'absent + incomplete. Disputed, pending and excused '
                          'records are excluded. The list is deterministic — '
                          'professors cannot hand-pick who is flagged.',
                          style: Theme.of(
                            context,
                          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                        ),
                      ],
                    ),
                    if (rows.isEmpty && filtering)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 24),
                        child: Text(
                          'No student matches these filters.',
                          textAlign: TextAlign.center,
                        ),
                      )
                    else if (rows.isEmpty)
                      FacultyEmptyState(
                        icon: Icons.verified_outlined,
                        title: 'No students to show',
                        message: query.status.isEmpty
                            ? 'Standing appears once classes have attendance.'
                            : 'No student has this standing.',
                      )
                    else
                      for (final row in rows)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: _AtRiskCard(
                            row: row,
                            onOpenStudent: () => context.push(
                              '/faculty/students/${row.studentId}'
                              '?sectionId=${Uri.encodeComponent(row.sectionId)}',
                            ),
                            onReferral: canFileChedReferral(row)
                                ? () => _fileReferral(row)
                                : null,
                          ),
                        ),
                    if (data != null)
                      ListPager(
                        page: serverPage(data),
                        onChanged: (value) =>
                            _list.apply(_list.query.copyWith(page: value)),
                      ),
                  ] else
                    _referralsTabView(context, tokens),
                ],
              ),
            ),
    );
  }

  Widget _referralsTabView(BuildContext context, BrandTokens tokens) {
    if (_referrals.isEmpty) {
      return FacultyEmptyState(
        icon: Icons.description_outlined,
        title: 'No CHED notices yet',
        message:
            'File a notice from the oversight list when a student is below '
            'the threshold or at risk.',
      );
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final referral in _referrals)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: CampusCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          referral.studentName,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(fontWeight: FontWeight.w700),
                        ),
                      ),
                      FacultyPill(
                        label:
                            referralStatusLabels[referral.status] ??
                            referral.status.wire,
                        background: referral.status == ReferralStatus.resolved
                            ? tokens.campus
                            : tokens.gold,
                        foreground: referral.status == ReferralStatus.resolved
                            ? tokens.onSurface
                            : tokens.deepMaroon,
                        border: referral.status == ReferralStatus.resolved
                            ? tokens.borderSubtle
                            : tokens.gold,
                      ),
                    ],
                  ),
                  Text(
                    '${referral.subjectName} · Sec ${referral.sectionName}',
                    style: Theme.of(
                      context,
                    ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                  ),
                  Text(
                    'Filed ${formatDateTimeLabel(referral.createdAt)} by '
                    '${referral.generatedByName.isEmpty ? '—' : referral.generatedByName}',
                    style: Theme.of(
                      context,
                    ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                  ),
                  if ((referral.note ?? '').trim().isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(referral.note!),
                    ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      OutlinedButton.icon(
                        onPressed: () => _downloadNotice(referral),
                        icon: const Icon(
                          Icons.picture_as_pdf_outlined,
                          size: 16,
                        ),
                        label: const Text('CHED notice'),
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size(0, 44),
                        ),
                      ),
                      if (_canTransition &&
                          nextReferralStatus(referral.status) != null)
                        ElevatedButton(
                          onPressed: () => _advanceReferral(referral),
                          style: ElevatedButton.styleFrom(
                            minimumSize: const Size(0, 44),
                            shape: const RoundedRectangleBorder(
                              borderRadius: BorderRadius.zero,
                            ),
                          ),
                          child: Text(
                            'Mark '
                            '${referralStatusLabels[nextReferralStatus(referral.status)!]}',
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
      ],
    );
  }

  Future<void> _fileReferral(StudentAtRisk row) async {
    final note = TextEditingController();
    final confirmed = await showCampusDialog<bool>(
      context,
      title: 'File CHED notice?',
      description:
          'CHED CMO No. 40 · Article V §21 notice of impending drop for '
          '${row.studentName} (${formatRatePercent(row.attendanceRate)} '
          'attendance). The slip is only issued while the deterministic engine '
          'flags the student.',
      child: CampusTextField(
        controller: note,
        label: 'Counselor note (optional)',
        hint: 'Context for the guidance office.',
        maxLines: 3,
        minLines: 2,
      ),
      actionBuilders: [
        (dialogContext) => TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: const Text('Cancel'),
        ),
        (dialogContext) => TextButton(
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: const Text('File notice'),
        ),
      ],
    );
    final noteText = note.text.trim();
    note.dispose();
    if (confirmed != true || !mounted) return;
    try {
      final referral = await ref
          .read(attendanceApiProvider)
          .generateAtRiskReferral(
            studentId: row.studentId,
            sectionId: row.sectionId,
            note: noteText.isEmpty ? null : noteText,
          );
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'CHED notice filed for ${row.studentName}.',
        tone: CampusToastTone.success,
      );
      await _downloadNotice(referral);
      await _load();
      if (!mounted) return;
      setState(() => _referralsTab = true);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        describeReferralError(error),
        tone: CampusToastTone.error,
      );
    } on Object catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to file the CHED notice: $error',
        tone: CampusToastTone.error,
      );
    }
  }

  Future<void> _advanceReferral(AtRiskReferral referral) async {
    final next = nextReferralStatus(referral.status);
    if (next == null) return;
    final confirmed = await showFacultyConfirm(
      context,
      title: 'Mark ${referralStatusLabels[next]!.toLowerCase()}?',
      message:
          '${referral.studentName}\'s referral moves from '
          '${referralStatusLabels[referral.status]!.toLowerCase()} to '
          '${referralStatusLabels[next]!.toLowerCase()}. The generating professor '
          'is notified.',
      confirmLabel: 'Update status',
    );
    if (!confirmed) return;
    try {
      await ref
          .read(attendanceApiProvider)
          .updateAtRiskReferral(referral.id, status: next);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Referral updated to ${referralStatusLabels[next]}.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } on Object catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to update the referral: $error',
        tone: CampusToastTone.error,
      );
    }
  }

  Future<void> _downloadNotice(AtRiskReferral referral) async {
    try {
      final download = await ref
          .read(docsApiProvider)
          .atRiskNotice(referral.id);
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } on Object catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to download the CHED notice: $error',
        tone: CampusToastTone.error,
      );
    }
  }
}

class _AtRiskCard extends StatelessWidget {
  const _AtRiskCard({
    required this.row,
    required this.onOpenStudent,
    this.onReferral,
  });

  final StudentAtRisk row;
  final VoidCallback onOpenStudent;
  final VoidCallback? onReferral;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final below = row.status == AttendanceStandingStatus.belowThreshold;
    final atRisk = row.status == AttendanceStandingStatus.atRisk;
    return CampusCard(
      onTap: onOpenStudent,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              NameMonogram(row.studentName, size: 36),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  row.studentName,
                  style: Theme.of(
                    context,
                  ).textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600),
                ),
              ),
              FacultyPill(
                label: atRiskStatusLabels[row.status] ?? row.status.wire,
                background: below
                    ? tokens.maroon
                    : atRisk
                    ? tokens.gold
                    : tokens.campus,
                foreground: below
                    ? Colors.white
                    : atRisk
                    ? tokens.deepMaroon
                    : tokens.onSurface,
                border: below
                    ? tokens.maroon
                    : atRisk
                    ? tokens.gold
                    : tokens.borderSubtle,
              ),
            ],
          ),
          Text(
            'Sec ${row.sectionName} · ${row.subjectName}',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          Text(
            '${row.studentNumber ?? ''} · ${row.professorName}',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted),
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: FacultyRateBar(
                  value: row.attendanceRate,
                  height: 8,
                  color: below
                      ? tokens.maroon
                      : atRisk
                      ? tokens.gold
                      : (tokens.isDark ? tokens.gold : tokens.maroon),
                ),
              ),
              const SizedBox(width: 10),
              Text(
                formatRatePercent(row.attendanceRate),
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w700),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            [
              'threshold ${row.thresholdPercent}%',
              if (row.absencesBeforeBelowThreshold != null &&
                  row.absencesBeforeBelowThreshold! > 0)
                '${row.absencesBeforeBelowThreshold} absence(s) of slack',
              if (row.lastAbsenceDate != null &&
                  row.lastAbsenceDate!.isNotEmpty)
                'last absence ${formatDisplayDate(row.lastAbsenceDate!)}',
            ].join(' · '),
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted),
          ),
          if (onReferral != null) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: onReferral,
              icon: const Icon(Icons.description_outlined, size: 16),
              label: const Text('File CHED notice'),
              style: OutlinedButton.styleFrom(minimumSize: const Size(0, 44)),
            ),
          ],
        ],
      ),
    );
  }
}
