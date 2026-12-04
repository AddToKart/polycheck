import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import 'widgets/faculty_shell.dart';

/// Every refused check-in from a phone faking its location, across the professor's classes, grouped by student.
/// Read-only: these attempts never counted as attendance. The list carries no location at all.
class FacultyFakeGpsScreen extends ConsumerStatefulWidget {
  const FacultyFakeGpsScreen({super.key});

  @override
  ConsumerState<FacultyFakeGpsScreen> createState() =>
      _FacultyFakeGpsScreenState();
}

class _FacultyFakeGpsScreenState extends ConsumerState<FacultyFakeGpsScreen> {
  List<FakeGpsAttempt>? _rows;
  String? _error;
  bool _loading = true;
  String _query = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = _rows == null;
      _error = null;
    });
    try {
      final rows = await ref.read(attendanceApiProvider).getFakeGpsAttempts();
      if (!mounted) return;
      setState(() {
        _rows = rows;
        _loading = false;
      });
    } on Object catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error is ApiRequestError
            ? error.message
            : 'Unable to load fake GPS attempts.';
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final rows = _rows ?? const <FakeGpsAttempt>[];
    final students = groupFakeGpsByStudent(filterFakeGps(rows, _query));
    final studentTotal = rows.map((row) => row.studentId).toSet().length;
    return FacultyScaffold(
      title: 'Fake GPS',
      subtitle: rows.isEmpty
          ? 'Check-ins refused for a faked location'
          : '${rows.length} refused ${rows.length == 1 ? 'attempt' : 'attempts'}'
                ' · $studentTotal ${studentTotal == 1 ? 'student' : 'students'}',
      body: _loading
          ? const FacultyLoading(label: 'Loading fake GPS attempts.')
          : _error != null && _rows == null
          ? FacultyError(message: _error!, onRetry: _load)
          : FacultyPageBody(
              refresh: _load,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Text(
                    'These attempts were refused and never counted as attendance. '
                    'Only the student and the class are kept here, not where they '
                    'were. Attempts older than 90 days are removed.',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: 12),
                  CampusTextField(
                    key: const ValueKey<String>('fake-gps-search'),
                    hint: 'Student name, number, subject or section',
                    prefixIcon: Icons.search,
                    onChanged: (value) => setState(() => _query = value),
                  ),
                  const SizedBox(height: 12),
                  if (students.isEmpty)
                    FacultyEmptyState(
                      icon: _query.isEmpty
                          ? Icons.verified_user_outlined
                          : Icons.search_off,
                      title: _query.isEmpty
                          ? 'No fake GPS attempts'
                          : 'No students match',
                      message: _query.isEmpty
                          ? 'When a student checks in from a phone faking its '
                                'location, the attempt is refused and listed here.'
                          : 'Search: “$_query”',
                    )
                  else
                    for (final student in students) ...<Widget>[
                      _FakeGpsStudentCard(student: student),
                      const SizedBox(height: 10),
                    ],
                ],
              ),
            ),
    );
  }
}

class _FakeGpsStudentCard extends StatelessWidget {
  const _FakeGpsStudentCard({required this.student});

  final FakeGpsStudent student;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final textTheme = Theme.of(context).textTheme;
    final count = student.attempts.length;
    return CampusCard(
      key: ValueKey<String>('fake-gps-student-${student.studentId}'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              NameMonogram(student.studentName, size: 36),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      student.studentName,
                      style: textTheme.bodyMedium?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    Text(
                      '${student.studentNumber ?? 'No student number'} · '
                      'last tried ${formatDateTime(student.lastAt)}',
                      style: textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              FacultyPill(
                icon: Icons.gpp_maybe_outlined,
                label:
                    '$count ${count == 1 ? 'attempt' : 'attempts'}'
                    '${student.classCount > 1 ? ' · ${student.classCount} classes' : ''}',
                background: tokens.maroon,
                foreground: Colors.white,
                border: tokens.maroon,
              ),
            ],
          ),
          const SizedBox(height: 8),
          for (final attempt in student.attempts)
            InkWell(
              onTap: () => context.push(
                '/faculty/sessions/${Uri.encodeComponent(attempt.sessionId)}',
              ),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6),
                child: Row(
                  children: <Widget>[
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            '${attempt.subjectName} · ${attempt.sectionLabel}',
                            style: textTheme.bodySmall?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          Text(
                            'Class on ${formatDisplayDate(attempt.classDate)} · '
                            'tried ${formatDateTime(attempt.timestamp)}'
                            '${attempt.offline ? ' · sent offline' : ''}',
                            style: textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                    const Icon(Icons.chevron_right, size: 18),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
