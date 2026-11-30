/// Orders codes the way people read them: room 2 before room 103, and
/// "SUBJ 2" before "SUBJ 10". Capitals do not matter.
int compareCodes(String left, String right) {
  final chunks = RegExp(r'\d+|\D+');
  final a = chunks.allMatches(left.toLowerCase()).toList();
  final b = chunks.allMatches(right.toLowerCase()).toList();
  for (var index = 0; index < a.length && index < b.length; index += 1) {
    final x = a[index].group(0)!;
    final y = b[index].group(0)!;
    final order = switch ((int.tryParse(x), int.tryParse(y))) {
      (final int m, final int n) => m.compareTo(n),
      _ => x.compareTo(y),
    };
    if (order != 0) return order;
  }
  return a.length.compareTo(b.length);
}
