import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';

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

/// Catalog-first subject picker (W6, plan §4.5).
///
/// A searchable sheet over `GET /subjects/catalog` (active subjects without
/// sections — the isolation-preserving browse list). Picking a subject hands
/// it back to the caller; an explicit "Not in the catalog?" escape hatch keeps
/// teacher self-service (D-A) reachable with the review copy attached.
///
/// The search is debounced server-side (300 ms) like the web catalog sheet;
/// an empty query loads the whole catalog once and filters locally between
/// keystrokes so the list never flickers.
Future<SubjectCatalogPick?> showSubjectCatalogSheet(BuildContext context) {
  return showCampusBottomSheet<SubjectCatalogPick>(
    context,
    title: 'Pick a subject from the catalog',
    maxHeight: MediaQuery.sizeOf(context).height * 0.65,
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
  Timer? _debounce;
  List<Subject> _catalog = const <Subject>[];
  bool _loading = true;
  String? _error;
  int _requestId = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load(''));
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _search.dispose();
    super.dispose();
  }

  Future<void> _load(String query) async {
    final requestId = ++_requestId;
    setState(() {
      _loading = _catalog.isEmpty;
      _error = null;
    });
    try {
      final subjects = await ref
          .read(subjectsApiProvider)
          .getSubjectCatalog(q: query.trim().isEmpty ? null : query.trim());
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _catalog = subjects;
        _loading = false;
      });
    } on ApiRequestError catch (error) {
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _loading = false;
        _error = error.message;
      });
    } catch (error) {
      if (!mounted || requestId != _requestId) return;
      setState(() {
        _loading = false;
        _error = 'The catalog could not be loaded: $error';
      });
    }
  }

  void _onSearchChanged(String value) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 300), () {
      if (!mounted) return;
      _load(value);
    });
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final query = _search.text.trim().toLowerCase();
    final listed = query.isEmpty
        ? _catalog
        : _catalog
              .where(
                (subject) =>
                    subject.name.toLowerCase().contains(query) ||
                    subject.code.toLowerCase().contains(query),
              )
              .toList(growable: false);

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CampusTextField(
          key: const ValueKey('subject-catalog-search'),
          controller: _search,
          label: 'Search',
          hint: 'Subject name or code',
          prefixIcon: Icons.search,
          onChanged: _onSearchChanged,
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
            onPressed: () => _load(_search.text),
          ),
        ] else if (listed.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Text(
              query.isEmpty
                  ? 'The catalog is empty. Create the first subject below.'
                  : 'No catalog subject matches "${_search.text}". '
                        'Create it below instead.',
              textAlign: TextAlign.center,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.muted),
            ),
          )
        else
          for (final subject in listed)
            ListTile(
              key: ValueKey('subject-catalog-${subject.id}'),
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(subject.name),
              subtitle: Text(
                subject.code,
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: tokens.muted),
              ),
              trailing: const Icon(Icons.chevron_right, size: 18),
              onTap: () => Navigator.of(
                context,
              ).pop(SubjectCatalogPick.subject(subject)),
            ),
        const Divider(height: 20),
        ListTile(
          key: const ValueKey('subject-catalog-create'),
          dense: true,
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.add, size: 18),
          title: const Text('Not in the catalog? Create a new subject'),
          subtitle: Text(
            'The super admin reviews new subjects.',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted),
          ),
          onTap: () =>
              Navigator.of(context).pop(const SubjectCatalogPick.createNew()),
        ),
      ],
    );
  }
}
