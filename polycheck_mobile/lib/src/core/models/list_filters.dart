/// Server-side list filtering. Mirrors `shared/src/types/list-filters.ts`.
///
/// Lists with a maximum are searched, filtered, counted and paged by the server, so older
/// matches are never lost.
library;

import '../utils/term.dart';

Map<String, dynamic> _map(Object? value) =>
    value is Map ? value.cast<String, dynamic>() : const <String, dynamic>{};

List<Map<String, dynamic>> _maps(Object? value) => value is List
    ? value.whereType<Map>().map(_map).toList(growable: false)
    : const <Map<String, dynamic>>[];

class FacetOption {
  const FacetOption(this.value, this.label);

  factory FacetOption.fromJson(Map<String, dynamic> json) =>
      FacetOption('${json['value']}', '${json['label']}');

  final String value;
  final String label;
}

/// A section choice, with what is needed to narrow it by the other choices.
class SectionFacet extends FacetOption {
  const SectionFacet(
    super.value,
    super.label, {
    this.termKey = '',
    this.course = '',
    this.subjectId = '',
    this.professorId = '',
  });

  factory SectionFacet.fromJson(Map<String, dynamic> json) => SectionFacet(
    '${json['value']}',
    '${json['label']}',
    termKey: json['termKey'] as String? ?? '',
    course: json['course'] as String? ?? '',
    subjectId: json['subjectId'] as String? ?? '',
    professorId: json['professorId'] as String? ?? '',
  );

  final String termKey;
  final String course;
  final String subjectId;
  final String professorId;
}

/// The terms that exist in the viewer's classes, and the one screens start on.
class TermList {
  const TermList({this.terms = const <Term>[], this.currentTermKey});

  factory TermList.fromJson(Map<String, dynamic> json) => TermList(
    terms: _maps(json['terms']).map(Term.fromJson).toList(growable: false),
    currentTermKey: json['currentTermKey'] as String?,
  );

  final List<Term> terms;
  final String? currentTermKey;
}

/// The choices that exist within the viewer's own scope.
class ListFacets {
  const ListFacets({
    this.terms = const <Term>[],
    this.currentTermKey,
    this.courses = const <FacetOption>[],
    this.subjects = const <FacetOption>[],
    this.sections = const <SectionFacet>[],
    this.professors = const <FacetOption>[],
  });

  factory ListFacets.fromJson(Map<String, dynamic> json) {
    List<FacetOption> options(Object? value) =>
        _maps(value).map(FacetOption.fromJson).toList(growable: false);
    return ListFacets(
      terms: _maps(json['terms']).map(Term.fromJson).toList(growable: false),
      currentTermKey: json['currentTermKey'] as String?,
      courses: options(json['courses']),
      subjects: options(json['subjects']),
      sections: _maps(
        json['sections'],
      ).map(SectionFacet.fromJson).toList(growable: false),
      professors: options(json['professors']),
    );
  }

  final List<Term> terms;
  final String? currentTermKey;
  final List<FacetOption> courses;
  final List<FacetOption> subjects;
  final List<SectionFacet> sections;
  final List<FacetOption> professors;

  /// Section choices that fit the other filters, so a list never offers an impossible pair.
  List<SectionFacet> sectionChoices({
    String? termKey,
    String course = '',
    String subjectId = '',
    String professorId = '',
  }) => sections
      .where(
        (section) =>
            (termKey == null ||
                termKey.isEmpty ||
                section.termKey == termKey) &&
            (course.isEmpty || section.course == course) &&
            (subjectId.isEmpty || section.subjectId == subjectId) &&
            (professorId.isEmpty || section.professorId == professorId),
      )
      .toList(growable: false);
}

class FilteredPage<T> {
  const FilteredPage({
    required this.items,
    this.total = 0,
    this.page = 1,
    this.pageSize = 20,
    this.totalPages = 1,
    this.statusCounts = const <String, int>{},
    this.appliedTerm,
    this.facets = const ListFacets(),
  });

  factory FilteredPage.fromJson(
    Map<String, dynamic> json,
    T Function(Map<String, dynamic>) item,
  ) => FilteredPage<T>(
    items: _maps(json['items']).map(item).toList(growable: false),
    total: (json['total'] as num?)?.toInt() ?? 0,
    page: (json['page'] as num?)?.toInt() ?? 1,
    pageSize: (json['pageSize'] as num?)?.toInt() ?? 20,
    totalPages: (json['totalPages'] as num?)?.toInt() ?? 1,
    statusCounts: <String, int>{
      for (final entry in _map(json['statusCounts']).entries)
        entry.key: (entry.value as num?)?.toInt() ?? 0,
    },
    appliedTerm: json['appliedTerm'] as String?,
    facets: ListFacets.fromJson(_map(json['facets'])),
  );

  final List<T> items;
  final int total;
  final int page;
  final int pageSize;
  final int totalPages;

  /// Counts per status tab, with every other filter applied.
  final Map<String, int> statusCounts;

  /// The term actually used: a term key, or null when every term is included.
  final String? appliedTerm;
  final ListFacets facets;
}

/// What a paged list asks for. Empty values are left out of the request.
///
/// [term] is `current`, `all` or a term key.
class ListPageQuery {
  const ListPageQuery({
    this.q = '',
    this.page = 1,
    this.pageSize,
    this.term = '',
    this.course = '',
    this.subjectId = '',
    this.sectionId = '',
    this.professorId = '',
    this.status = '',
    this.state = '',
    this.from = '',
    this.to = '',
    this.reason = '',
    this.evidence = '',
    this.sort = '',
  });

  final String q;
  final int page;
  final int? pageSize;
  final String term;
  final String course;
  final String subjectId;
  final String sectionId;
  final String professorId;
  final String status;
  final String state;
  final String from;
  final String to;
  final String reason;
  final String evidence;
  final String sort;

  /// A new query. Changing anything but the page starts again from the first page.
  ListPageQuery copyWith({
    String? q,
    int? page,
    int? pageSize,
    String? term,
    String? course,
    String? subjectId,
    String? sectionId,
    String? professorId,
    String? status,
    String? state,
    String? from,
    String? to,
    String? reason,
    String? evidence,
    String? sort,
  }) => ListPageQuery(
    q: q ?? this.q,
    page: page ?? 1,
    pageSize: pageSize ?? this.pageSize,
    term: term ?? this.term,
    course: course ?? this.course,
    subjectId: subjectId ?? this.subjectId,
    sectionId: sectionId ?? this.sectionId,
    professorId: professorId ?? this.professorId,
    status: status ?? this.status,
    state: state ?? this.state,
    from: from ?? this.from,
    to: to ?? this.to,
    reason: reason ?? this.reason,
    evidence: evidence ?? this.evidence,
    sort: sort ?? this.sort,
  );

  Map<String, dynamic> toQuery() => <String, dynamic>{
    for (final entry in <String, String>{
      'q': q.trim(),
      'term': term,
      'course': course,
      'subjectId': subjectId,
      'sectionId': sectionId,
      'professorId': professorId,
      'status': status,
      'state': state,
      'from': from,
      'to': to,
      'reason': reason,
      'evidence': evidence,
      'sort': sort,
    }.entries)
      if (entry.value.isNotEmpty) entry.key: entry.value,
    'page': page,
    'pageSize': ?pageSize,
  };

  @override
  bool operator ==(Object other) =>
      other is ListPageQuery &&
      other.toQuery().toString() == toQuery().toString();

  @override
  int get hashCode => toQuery().toString().hashCode;
}
