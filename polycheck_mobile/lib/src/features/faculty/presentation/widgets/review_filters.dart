import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';

/// The filters the dispute and excuse queues share. A review queue starts on every term,
/// so work waiting from an earlier term is never hidden.
List<ListFilter> reviewFilters<T>(
  BuildContext context,
  PagedListController<T> list, {
  List<ListFilter> extra = const <ListFilter>[],
}) {
  final query = list.query;
  final facets = list.facets;
  final term = query.term.isEmpty || query.term == 'all' ? null : query.term;
  return [
    facetFilter(
      id: 'section',
      label: 'Section',
      allLabel: 'All sections',
      value: query.sectionId,
      choices: facets.sectionChoices(termKey: term, subjectId: query.subjectId),
      onChanged: (value) => list.apply(list.query.copyWith(sectionId: value)),
    ),
    dateFilter(
      context,
      from: query.from,
      to: query.to,
      onChanged: (from, to) =>
          list.apply(list.query.copyWith(from: from, to: to)),
    ),
    termFilter(
      terms: facets.terms,
      currentTermKey: facets.currentTermKey,
      value: query.term,
      startsOnCurrent: false,
      onChanged: (value) =>
          list.apply(list.query.copyWith(term: value, sectionId: '')),
    ),
    facetFilter(
      id: 'subject',
      label: 'Subject',
      allLabel: 'All subjects',
      value: query.subjectId,
      choices: facets.subjects,
      onChanged: (value) =>
          list.apply(list.query.copyWith(subjectId: value, sectionId: '')),
    ),
    ...extra,
  ];
}

const List<ListOption> reviewSortOptions = <ListOption>[
  ListOption('', 'Newest first'),
  ListOption('oldest', 'Oldest first'),
  ListOption('student', 'Student (A to Z)'),
];

/// What the server is asked: the pending tab unless the resolved one is chosen.
ListPageQuery reviewRequest(ListPageQuery query) => query.copyWith(
  state: query.state.isEmpty ? 'pending' : query.state,
  term: query.term.isEmpty ? 'all' : query.term,
  page: query.page,
);

/// Clearing the filters stays on the same tab.
ListPageQuery clearedReviewQuery(ListPageQuery query) =>
    ListPageQuery(state: query.state);
