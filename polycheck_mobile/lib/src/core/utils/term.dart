/// School terms. A section's `semester` is free text, so different spellings of the same term
/// (`1st Semester AY 2026-2027`, `First Semester, AY 2026-2027`) must filter and match as one.
/// Mirrors `shared/src/utils/term.ts`.
library;

class Term {
  const Term(this.key, this.label);

  /// Stable id used in filters, such as `2026-1`.
  final String key;

  /// The one spelling shown to people, such as `1st Semester AY 2026-2027`.
  final String label;

  factory Term.fromJson(Map<String, dynamic> json) =>
      Term('${json['key']}', '${json['label']}');

  @override
  bool operator ==(Object other) =>
      other is Term && other.key == key && other.label == label;

  @override
  int get hashCode => Object.hash(key, label);

  @override
  String toString() => 'Term($key, $label)';
}

const List<String> _periodLabels = ['1st Semester', '2nd Semester', 'Summer'];

/// 1, 2 or 3 for the first semester, the second and the summer term.
int? _periodOf(String text) {
  if (RegExp(r'\b(summer|midyear|mid-year)\b').hasMatch(text)) return 3;
  if (RegExp(r'\b(1st|first)\b').hasMatch(text)) return 1;
  if (RegExp(r'\b(2nd|second)\b').hasMatch(text)) return 2;
  return null;
}

/// The academic year's first calendar year, from `2026-2027`, `2026–27` or similar.
int? _academicYearOf(String text) {
  final range = RegExp(
    r'\b(20\d{2})\s*[-–/]\s*(20\d{2}|\d{2})\b',
  ).firstMatch(text);
  if (range == null) return null;
  final first = range.group(1)!;
  final second = range.group(2)!;
  final start = int.parse(first);
  final end = int.parse(
    second.length == 2 ? '${first.substring(0, 2)}$second' : second,
  );
  return end == start + 1 ? start : null;
}

/// Reads a semester name. A name that does not say both a period and an academic year keeps its
/// own text, so it still filters as itself instead of disappearing.
Term? parseTerm(String? semester) {
  final raw = (semester ?? '').trim().replaceAll(RegExp(r'\s+'), ' ');
  if (raw.isEmpty) return null;
  final text = raw.toLowerCase();
  final period = _periodOf(text);
  final year = _academicYearOf(text);
  if (period != null && year != null) {
    return Term(
      '$year-$period',
      '${_periodLabels[period - 1]} AY $year-${year + 1}',
    );
  }
  return Term('other:$text', raw);
}

/// True when the semester name belongs to the term with this key.
bool isInTerm(String? semester, String termKey) =>
    parseTerm(semester)?.key == termKey;

/// The distinct terms among these semester names, newest first; unreadable names come last.
List<Term> listTerms(Iterable<String?> semesters) {
  final terms = <String, Term>{};
  for (final semester in semesters) {
    final term = parseTerm(semester);
    if (term != null) terms.putIfAbsent(term.key, () => term);
  }
  bool unreadable(Term term) => term.key.startsWith('other:');
  return terms.values.toList()..sort((left, right) {
    if (unreadable(left) != unreadable(right)) return unreadable(left) ? 1 : -1;
    return right.key.compareTo(left.key);
  });
}

/// The term screens start on: the one the administrator chose, when classes exist in it;
/// otherwise the newest term that has classes.
Term? pickCurrentTerm(List<Term> terms, [String? chosen]) {
  final choice = parseTerm(chosen);
  if (choice != null) {
    for (final term in terms) {
      if (term.key == choice.key) return term;
    }
  }
  return terms.isEmpty ? null : terms.first;
}
