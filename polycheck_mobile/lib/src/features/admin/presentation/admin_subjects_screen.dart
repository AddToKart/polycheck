import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/api/api_providers.dart';
import '../../../core/models/subject.dart';
import '../../../core/models/subject_lifecycle.dart';
import '../../../core/network/api_error.dart';
import '../../../core/theme/brand_theme.dart';
import '../../../core/utils/list_search.dart';
import '../../../core/utils/section_label.dart';
import '../../../core/widgets/campus_badge.dart';
import '../../../core/widgets/campus_bottom_sheet.dart';
import '../../../core/widgets/campus_button.dart';
import '../../../core/widgets/campus_card.dart';
import '../../../core/widgets/campus_empty_state.dart';
import '../../../core/widgets/campus_text_field.dart';
import '../../../core/widgets/campus_toast.dart';
import '../../../core/widgets/form_feedback.dart';
import '../../../core/widgets/list_controls.dart';
import '../domain/admin_access.dart';
import 'widgets/admin_common.dart';

/// Who teaches each section of a subject, described for the administrator.
/// Picking one opens the read-only section inspector.
Future<Section?> showAdminSubjectSectionsSheet(
  BuildContext context, {
  required Subject subject,
  required List<Section> sections,
}) {
  return showCampusBottomSheet<Section>(
    context,
    title: 'Sections of ${subject.code}',
    child: sections.isEmpty
        ? Padding(
            padding: const EdgeInsets.symmetric(vertical: 24),
            child: Text(
              'No professor has adopted this subject into a section yet.',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: BrandTheme.of(context).muted,
              ),
            ),
          )
        : Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final section in sections)
                ListTile(
                  key: ValueKey('admin-section-${section.id}'),
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    formatSectionHeading(
                      section: section.section,
                      course: section.course,
                    ),
                  ),
                  subtitle: Text(
                    '${section.teacherName}'
                    '${section.studentCount > 0 ? ' · ${section.studentCount} students' : ''}'
                    '${section.room.trim().isEmpty ? '' : ' · ${section.room}'}',
                  ),
                  trailing: const Icon(Icons.chevron_right, size: 18),
                  onTap: () => Navigator.of(context).pop(section),
                ),
            ],
          ),
  );
}

/// Institution subject catalog ("data bank") — W6 admin console surface.
///
/// Super admins create, edit, approve, archive and restore subjects. A
/// professor's new subject waits for approval before others can use it. Rows
/// come from `GET /subjects` (super-admin rows include `createdBy`); the
/// archived tab reads `GET /subjects?archived=true` and tolerates an older
/// server.
enum _CatalogView { current, waiting, archived }

class AdminSubjectsScreen extends ConsumerStatefulWidget {
  const AdminSubjectsScreen({super.key});

  @override
  ConsumerState<AdminSubjectsScreen> createState() =>
      _AdminSubjectsScreenState();
}

class _AdminSubjectsScreenState extends ConsumerState<AdminSubjectsScreen> {
  final TextEditingController _search = TextEditingController();
  List<Subject> _subjects = const <Subject>[];
  List<Subject> _archived = const <Subject>[];
  _CatalogView _view = _CatalogView.current;
  int _page = 1;
  bool _loading = true;
  String? _error;
  String? _busyId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _load();
    });
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<List<Subject>> _loadArchived() async {
    try {
      return await ref.read(subjectsApiProvider).getArchivedSubjects();
    } catch (_) {
      // A failure here (or an older server) must not hide current subjects.
      return const <Subject>[];
    }
  }

  Future<void> _load() async {
    setState(() {
      _loading = _subjects.isEmpty;
      _error = null;
    });
    try {
      final results = await Future.wait<Object>(<Future<Object>>[
        ref.read(subjectsApiProvider).getSubjects(),
        _loadArchived(),
      ]);
      if (!mounted) return;
      setState(() {
        _subjects = results[0] as List<Subject>;
        _archived = results[1] as List<Subject>;
        _loading = false;
      });
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load the catalog: $error';
      });
    }
  }

  bool get _showArchived => _view == _CatalogView.archived;

  List<Subject> get _waiting => _subjects
      .where((subject) => subject.awaitingApproval)
      .toList(growable: false);

  void _show(_CatalogView view) => setState(() {
    _view = view;
    _page = 1;
  });

  /// Shares a professor's subject with every professor.
  Future<void> _approve(Subject subject) async {
    if (_busyId != null) return;
    final confirmed = await showAdminConfirm(
      context,
      title: 'Approve ${subject.code}?',
      message:
          'Every professor will see ${subject.name} in the catalog. To refuse '
          'it, archive it instead.',
      confirmLabel: 'Approve',
    );
    if (!confirmed || !mounted) return;
    setState(() => _busyId = subject.id);
    try {
      await ref.read(subjectsApiProvider).approveSubject(subject.id);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${subject.code} approved.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  List<Subject> get _listed {
    final listed = switch (_view) {
      _CatalogView.current => _subjects,
      _CatalogView.waiting => _waiting,
      _CatalogView.archived => _archived,
    };
    return listed
        .where(
          (subject) => matchesQuery(_search.text, [
            subject.name,
            subject.code,
            subject.description,
          ]),
        )
        .toList(growable: false);
  }

  Future<void> _openCreate() async {
    await context.push('/admin/subjects/create');
    if (mounted) _load();
  }

  Future<void> _openEdit(Subject subject) async {
    final saved = await showCampusBottomSheet<bool>(
      context,
      title: 'Edit ${subject.code}',
      child: _SubjectEditSheet(subject: subject),
    );
    if (saved == true && mounted) _load();
  }

  Future<void> _archive(Subject subject) async {
    if (_busyId != null) return;
    final confirmed = await showAdminConfirm(
      context,
      title: 'Archive ${subject.code}?',
      message:
          'It disappears from every list and becomes read-only. After '
          '$archiveEvidenceRetentionDays days its class photos, excuse '
          'photos, location data and scan logs are permanently erased. '
          'Attendance results are kept. You can restore it later.',
      confirmLabel: 'Archive',
    );
    if (!confirmed || !mounted) return;
    setState(() => _busyId = subject.id);
    try {
      final lifecycle = await ref.read(subjectsApiProvider).archive(subject.id);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${subject.code} archived · ${_countLine(lifecycle)}',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to archive ${subject.code}: $error',
        tone: CampusToastTone.error,
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _restore(Subject subject) async {
    if (_busyId != null) return;
    setState(() => _busyId = subject.id);
    try {
      await ref.read(subjectsApiProvider).restore(subject.id);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${subject.code} restored.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to restore ${subject.code}: $error',
        tone: CampusToastTone.error,
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  String _countLine(SubjectLifecycle lifecycle) {
    final parts = <String>[
      '${lifecycle.counts.sections} section(s)',
      '${lifecycle.counts.sessions} class meeting(s)',
      '${lifecycle.counts.attendanceRecords} record(s)',
    ];
    return parts.join(', ');
  }

  @override
  Widget build(BuildContext context) {
    final listed = _listed;
    final page = ListPage<Subject>(listed, _page);

    return AdminScaffold(
      title: 'Subjects',
      subtitle: 'Institution subject catalog',
      section: AdminSection.subjects,
      actions: [
        IconButton(
          tooltip: 'Refresh subjects',
          onPressed: _loading ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
        IconButton(
          key: const ValueKey('admin-subject-create'),
          tooltip: 'New subject',
          onPressed: _openCreate,
          icon: const Icon(Icons.add),
        ),
      ],
      body: _loading
          ? const AdminLoading(label: 'Loading the catalog…')
          : _error != null && _subjects.isEmpty
          ? AdminErrorState(message: _error!, onRetry: _load)
          : RefreshIndicator(
              color: BrandTheme.of(context).maroon,
              onRefresh: _load,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(16),
                children: [
                  CampusTextField(
                    key: const ValueKey('admin-subject-search'),
                    controller: _search,
                    label: 'Search',
                    hint: 'Subject name or code',
                    prefixIcon: Icons.search,
                    onChanged: (_) => setState(() => _page = 1),
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      AdminFilterChip(
                        label: 'Current (${_subjects.length})',
                        selected: _view == _CatalogView.current,
                        onSelected: () => _show(_CatalogView.current),
                      ),
                      AdminFilterChip(
                        label: 'Waiting for approval (${_waiting.length})',
                        selected: _view == _CatalogView.waiting,
                        onSelected: () => _show(_CatalogView.waiting),
                      ),
                      AdminFilterChip(
                        label: 'Archived (${_archived.length})',
                        selected: _showArchived,
                        onSelected: () => _show(_CatalogView.archived),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  if (listed.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 32),
                      child: CampusEmptyState(
                        icon: Icons.menu_book_outlined,
                        title: switch (_view) {
                          _CatalogView.archived => 'Nothing is archived',
                          _CatalogView.waiting => 'Nothing is waiting',
                          _CatalogView.current => 'No subject matches',
                        },
                        message: switch (_view) {
                          _CatalogView.archived =>
                            'Archived subjects appear here at the end of a '
                                'semester.',
                          _CatalogView.waiting =>
                            'New subjects from professors appear here for '
                                'approval.',
                          _CatalogView.current =>
                            'Create the first catalog subject with the + '
                                'button.',
                        },
                      ),
                    )
                  else ...[
                    for (final subject in page.items)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _SubjectRow(
                          subject: subject,
                          archived: _showArchived,
                          busy: _busyId == subject.id,
                          onApprove: () => _approve(subject),
                          onEdit: () => _openEdit(subject),
                          onArchive: () => _archive(subject),
                          onRestore: () => _restore(subject),
                          onSections: () => _openSections(subject),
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

  /// Administrative inspector: lists the subject's sections and opens the
  /// read-only section inspector for one of them.
  Future<void> _openSections(Subject subject) async {
    if (_busyId != null) return;
    setState(() => _busyId = subject.id);
    try {
      final sections = await ref
          .read(sectionsApiProvider)
          .getSections(subjectId: subject.id);
      if (!mounted) return;
      final picked = await showAdminSubjectSectionsSheet(
        context,
        subject: subject,
        sections: sections,
      );
      if (picked == null || !mounted) return;
      await context.push('/admin/sections/${Uri.encodeComponent(picked.id)}');
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }
}

class _SubjectRow extends StatelessWidget {
  const _SubjectRow({
    required this.subject,
    required this.archived,
    required this.busy,
    required this.onApprove,
    required this.onEdit,
    required this.onArchive,
    required this.onRestore,
    required this.onSections,
  });

  final Subject subject;
  final bool archived;
  final bool busy;
  final VoidCallback onApprove;
  final VoidCallback onEdit;
  final VoidCallback onArchive;
  final VoidCallback onRestore;
  final VoidCallback onSections;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final creator = subject.createdBy;
    final teacherCreated = creator != null && creator.fullName.isNotEmpty;
    final waiting = !archived && subject.awaitingApproval;

    return CampusCard(
      semanticLabel:
          '${subject.name} subject, ${archived ? 'archived' : 'active'}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            subject.name,
                            style: text.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        CampusBadge(
                          label: subject.code,
                          background: tokens.campus,
                          foreground: tokens.maroon,
                          border: tokens.borderSubtle,
                          dense: true,
                        ),
                      ],
                    ),
                    if ((subject.description ?? '').trim().isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        subject.description!,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: text.bodySmall?.copyWith(color: tokens.muted),
                      ),
                    ],
                    if (teacherCreated || waiting) ...[
                      const SizedBox(height: 6),
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: [
                          if (teacherCreated)
                            CampusBadge(
                              label: 'Added by ${creator.fullName}',
                              background: tokens.campus,
                              foreground: tokens.onSurface,
                              border: tokens.borderSubtle,
                              icon: Icons.person_outline,
                              dense: true,
                            ),
                          if (waiting)
                            CampusBadge(
                              label: 'Waiting for approval',
                              background: tokens.gold.withValues(alpha: 0.18),
                              foreground: tokens.isDark
                                  ? tokens.gold
                                  : tokens.maroon,
                              border: tokens.gold,
                              icon: Icons.hourglass_empty,
                              dense: true,
                            ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (waiting) ...[
            CampusButton(
              key: ValueKey('admin-subject-approve-${subject.id}'),
              label: 'Approve',
              icon: Icons.check,
              onPressed: busy ? null : onApprove,
            ),
            const SizedBox(height: 4),
          ],
          // Wraps on a narrow phone instead of running off the edge.
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (!archived) ...[
                TextButton.icon(
                  key: ValueKey('admin-subject-sections-${subject.id}'),
                  onPressed: busy ? null : onSections,
                  icon: const Icon(Icons.list_alt_outlined, size: 16),
                  label: const Text('Sections'),
                ),
                const SizedBox(width: 4),
                TextButton.icon(
                  key: ValueKey('admin-subject-edit-${subject.id}'),
                  onPressed: busy ? null : onEdit,
                  icon: const Icon(Icons.edit_outlined, size: 16),
                  label: const Text('Edit'),
                ),
                const SizedBox(width: 4),
                TextButton.icon(
                  key: ValueKey('admin-subject-archive-${subject.id}'),
                  onPressed: busy ? null : onArchive,
                  icon: const Icon(Icons.inventory_2_outlined, size: 16),
                  label: const Text('Archive'),
                ),
              ] else
                TextButton.icon(
                  key: ValueKey('admin-subject-restore-${subject.id}'),
                  onPressed: busy ? null : onRestore,
                  icon: const Icon(Icons.restore, size: 16),
                  label: const Text('Restore'),
                ),
              if (busy) ...[
                const SizedBox(width: 8),
                const SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }
}

/// Edit sheet: name / code / description with the duplicate-code 409 surfaced
/// inline under the fields.
class _SubjectEditSheet extends ConsumerStatefulWidget {
  const _SubjectEditSheet({required this.subject});

  final Subject subject;

  @override
  ConsumerState<_SubjectEditSheet> createState() => _SubjectEditSheetState();
}

class _SubjectEditSheetState extends ConsumerState<_SubjectEditSheet> {
  late final TextEditingController _name = TextEditingController(
    text: widget.subject.name,
  );
  late final TextEditingController _code = TextEditingController(
    text: widget.subject.code,
  );
  late final TextEditingController _description = TextEditingController(
    text: widget.subject.description ?? '',
  );
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _code.dispose();
    _description.dispose();
    super.dispose();
  }

  bool get _changed =>
      _name.text.trim() != widget.subject.name ||
      _code.text.trim() != widget.subject.code ||
      _description.text.trim() != (widget.subject.description ?? '');

  Future<void> _save() async {
    if (_saving || !_changed) return;
    final name = _name.text.trim();
    final code = _code.text.trim();
    if (name.isEmpty || code.isEmpty) {
      setState(() => _error = 'The subject needs a name and a code.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await ref
          .read(subjectsApiProvider)
          .updateSubject(
            widget.subject.id,
            name: name,
            code: code,
            description: _description.text.trim().isEmpty
                ? null
                : _description.text.trim(),
          );
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${widget.subject.code} updated.',
        tone: CampusToastTone.success,
      );
      Navigator.of(context).pop(true);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = 'The subject could not be saved: $error';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CampusTextField(
          key: const ValueKey('admin-subject-edit-name'),
          controller: _name,
          label: 'Subject name',
          textCapitalization: TextCapitalization.words,
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 12),
        CampusTextField(
          key: const ValueKey('admin-subject-edit-code'),
          controller: _code,
          label: 'Subject code',
          textCapitalization: TextCapitalization.characters,
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 12),
        CampusTextField(
          controller: _description,
          label: 'Description (optional)',
          maxLines: 3,
          minLines: 2,
          textCapitalization: TextCapitalization.sentences,
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 14),
        FormProblems(problems: [?_error]),
        CampusButton(
          key: const ValueKey('admin-subject-edit-save'),
          label: 'Save changes',
          icon: Icons.save_outlined,
          loading: _saving,
          onPressed: _saving || !_changed ? null : _save,
        ),
        const SizedBox(height: 8),
        CampusButton(
          label: 'Cancel',
          variant: CampusButtonVariant.outline,
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
        ),
      ],
    );
  }
}
