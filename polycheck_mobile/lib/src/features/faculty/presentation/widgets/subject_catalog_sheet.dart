import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';
import '../../../../core/utils/natural_sort.dart';

/// What the catalog sheet resolved to.
///
/// Dismissing the sheet (bar tap / scrim) returns null from the future; a
/// picked subject and the explicit "create new" escape hatch are distinguishable
/// so the caller can route each correctly.
class SubjectCatalogPick {
  const SubjectCatalogPick.subject(this.subject) : createNew = false;

  const SubjectCatalogPick.createNew() : subject = null, createNew = true;

  final Subject? subject;
  final bool createNew;
}

/// Catalog-first subject picker (W6, plan §4.5). Mirrors the web "Add a
/// subject" page.
///
/// A sheet over `GET /subjects/catalog` (the isolation-preserving browse list):
/// instant search by code or name, "All" or "My subjects", ten to a page.
/// Picking a subject hands it back to the caller; creating a new one stays in
/// view above the list.
Future<SubjectCatalogPick?> showSubjectCatalogSheet(BuildContext context) {
  return showCampusBottomSheet<SubjectCatalogPick>(
    context,
    title: 'Add a subject',
    maxHeight: MediaQuery.sizeOf(context).height * 0.85,
    child: const SubjectCatalogSheet(),
  );
}

class SubjectCatalogSheet extends ConsumerStatefulWidget {
  const SubjectCatalogSheet({super.key});

  @override
  ConsumerState<SubjectCatalogSheet> createState() =>
      _SubjectCatalogSheetState();
}

class _SubjectCatalogSheetState extends ConsumerState<SubjectCatalogSheet> {
  final TextEditingController _search = TextEditingController();
  List<Subject> _catalog = const <Subject>[];
  bool _loading = true;
  String? _error;
  bool _onlyMine = false;
  int _page = 1;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  /// The whole catalog is loaded once; searching and paging then never wait.
  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final subjects = await ref.read(subjectsApiProvider).getSubjectCatalog();
      if (!mounted) return;
      setState(() {
        _catalog = [...subjects]..sort((a, b) => compareCodes(a.code, b.code));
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
        _error = 'The catalog could not be loaded: $error';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final muted = text.bodySmall?.copyWith(color: tokens.muted);
    final query = _search.text.trim();
    final mine = _catalog.where((subject) => subject.mine).length;
    final matched = _catalog
        .where(
          (subject) =>
              (!_onlyMine || subject.mine) &&
              matchesQuery(query, <String?>[subject.code, subject.name]),
        )
        .toList(growable: false);
    final page = ListPage<Subject>(matched, _page);

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CampusTextField(
          key: const ValueKey('subject-catalog-search'),
          controller: _search,
          label: 'Search',
          hint: 'Subject code or name',
          prefixIcon: Icons.search,
          onChanged: (_) => setState(() => _page = 1),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 6,
          children: [
            for (final (onlyMine, label) in <(bool, String)>[
              (false, 'All (${_catalog.length})'),
              (true, 'My subjects ($mine)'),
            ])
              ChoiceChip(
                label: Text(label),
                selected: _onlyMine == onlyMine,
                onSelected: (_) => setState(() {
                  _onlyMine = onlyMine;
                  _page = 1;
                }),
              ),
          ],
        ),
        const SizedBox(height: 8),
        CampusButton(
          key: const ValueKey('subject-catalog-create'),
          label: 'Not in the catalog? Create a new subject',
          icon: Icons.add,
          variant: CampusButtonVariant.outline,
          onPressed: () =>
              Navigator.of(context).pop(const SubjectCatalogPick.createNew()),
        ),
        const SizedBox(height: 4),
        Text(
          'You can use it right away; others see it once an administrator '
          'approves it.',
          style: muted,
        ),
        const SizedBox(height: 8),
        if (_loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
          )
        else if (_error != null) ...[
          FormProblems(title: 'That did not work', problems: [_error!]),
          const SizedBox(height: 8),
          CampusButton(
            key: const ValueKey('subject-catalog-retry'),
            label: 'Try again',
            variant: CampusButtonVariant.outline,
            onPressed: _load,
          ),
        ] else if (matched.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Text(
              query.isNotEmpty
                  ? 'No catalog subject matches "$query".'
                  : _onlyMine
                  ? 'You have not added or taught any catalog subject yet.'
                  : 'The catalog is empty. Create the first subject.',
              textAlign: TextAlign.center,
              style: muted,
            ),
          )
        else ...[
          for (final subject in page.items)
            _SubjectRow(
              subject: subject,
              onTap: () => Navigator.of(
                context,
              ).pop(SubjectCatalogPick.subject(subject)),
            ),
          ListPager(
            page: page,
            onChanged: (next) => setState(() => _page = next),
          ),
        ],
      ],
    );
  }
}

class _SubjectRow extends StatelessWidget {
  const _SubjectRow({required this.subject, required this.onTap});

  final Subject subject;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final accent = tokens.isDark ? tokens.gold : tokens.maroon;
    final tags = <String>[
      if (subject.mine) 'Yours',
      if (subject.awaitingApproval) 'Waiting for approval',
    ];
    return InkWell(
      key: ValueKey('subject-catalog-${subject.id}'),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10),
        decoration: BoxDecoration(
          border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    subject.code,
                    style: text.labelMedium?.copyWith(
                      color: accent,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(subject.name, style: text.bodyMedium),
                  if (tags.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      tags.join(' · ').toUpperCase(),
                      style: text.labelSmall?.copyWith(
                        color: tokens.muted,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 0.5,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(width: 8),
            Icon(Icons.add_circle_outline, size: 22, color: accent),
          ],
        ),
      ),
    );
  }
}
