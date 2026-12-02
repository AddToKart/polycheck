import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import '../data/schedule_mode.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/room_picker.dart';
import 'widgets/subject_catalog_sheet.dart';

const String customCourseOption = '__custom__';
const List<String> semesterOptions = <String>[
  '1st Semester AY 2026-2027',
  '2nd Semester AY 2026-2027',
  'Summer AY 2026-2027',
];

/// Backend `CreateSectionDto` caps (`backend/src/sections/dto/
/// create-section.dto.ts`) — validated locally so a long value surfaces as a
/// field error instead of a 400 round trip.
const int sectionCourseMaxLength = 30;
const int sectionLabelMaxLength = 100;
const int sectionRoomMaxLength = 100;
const int sectionMeetingRoomMaxLength = 100;
const int sectionSemesterMaxLength = 100;

class _ScheduleRow {
  _ScheduleRow({
    required this.day,
    required String startTime,
    required String endTime,
  }) : start = TextEditingController(text: startTime),
       end = TextEditingController(text: endTime);

  String day;
  final TextEditingController start;
  final TextEditingController end;
  RoomValue roomValue = const RoomValue();

  void dispose() {
    start.dispose();
    end.dispose();
  }
}

/// Create a section of a parent subject (course, room, schedule, semester).
///
/// [subjectId] is optional since the catalog wave: deep links from a subject
/// detail keep prefilling it, while the standalone route opens with the
/// catalog-first subject picker at the top and submit requires a choice.
class SectionCreateScreen extends ConsumerStatefulWidget {
  const SectionCreateScreen({super.key, this.subjectId});

  final String? subjectId;

  @override
  ConsumerState<SectionCreateScreen> createState() =>
      _SectionCreateScreenState();
}

class _SectionCreateScreenState extends ConsumerState<SectionCreateScreen> {
  final TextEditingController _section = TextEditingController();
  final TextEditingController _customCourse = TextEditingController();
  final List<_ScheduleRow> _schedule = <_ScheduleRow>[];
  RoomValue _roomValue = const RoomValue();
  String _courseSelection = '';
  String _semester = semesterOptions.first;
  Subject? _subject;
  bool _loading = true;
  bool _submitting = false;
  String? _error;
  String? _subjectError;
  String? _sectionError;
  String? _courseError;
  String? _roomError;
  String? _scheduleError;

  @override
  void initState() {
    super.initState();
    _schedule.add(
      _ScheduleRow(day: 'Mon', startTime: '09:00', endTime: '10:30'),
    );
    if (widget.subjectId == null) {
      // No subject deep-linked: the picker at the top owns the choice.
      _loading = false;
    } else {
      WidgetsBinding.instance.addPostFrameCallback((_) => _loadSubject());
    }
  }

  @override
  void dispose() {
    _section.dispose();
    _customCourse.dispose();
    for (final row in _schedule) {
      row.dispose();
    }
    super.dispose();
  }

  Future<void> _loadSubject() async {
    try {
      final subject = await ref
          .read(subjectsApiProvider)
          .getSubject(widget.subjectId!);
      if (!mounted) return;
      setState(() {
        _subject = subject;
        _loading = false;
      });
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = error.message;
      });
    }
  }

  Future<void> _pickSubject() async {
    final pick = await showSubjectCatalogSheet(context);
    if (!mounted || pick == null) return;
    final subject = pick.subject;
    if (subject == null) {
      // The escape hatch routes to the standalone create-subject form; coming
      // back re-opens this screen's picker through the normal flow.
      await context.push('/faculty/subjects/create');
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Subject created. Pick it from the catalog to add its section.',
        tone: CampusToastTone.info,
      );
      return;
    }
    setState(() {
      _subject = subject;
      _subjectError = null;
    });
  }

  String get _resolvedCourse =>
      (_courseSelection == customCourseOption
              ? _customCourse.text
              : _courseSelection)
          .trim();

  Future<void> _pickCourse() async {
    final selection = await showCampusBottomSheet<String>(
      context,
      title: 'Course',
      child: _CoursePickerSheet(selectedCode: _courseSelection),
    );
    if (selection == null || !mounted) return;
    setState(() {
      _courseSelection = selection;
      _courseError = null;
    });
  }

  void _addScheduleRow() {
    setState(() {
      _schedule.add(
        _ScheduleRow(day: 'Wed', startTime: '09:00', endTime: '10:30'),
      );
      _scheduleError = null;
    });
  }

  bool _validTime(String value) =>
      RegExp(r'^([01]\d|2[0-3]):[0-5]\d$').hasMatch(value.trim());

  Future<void> _submit() async {
    if (_submitting) return;
    final subject = _subject;
    final section = _section.text.trim();
    final room = _roomValue.room.trim();
    final course = _resolvedCourse;
    String? scheduleError;
    String? meetingRoomError;
    final slots = <CreateSectionScheduleSlot>[];
    for (final row in _schedule) {
      final start = row.start.text.trim();
      final end = row.end.text.trim();
      final meetingRoom = row.roomValue.room.trim();
      if (!_validTime(start) || !_validTime(end) || end.compareTo(start) <= 0) {
        scheduleError =
            'Each meeting needs a valid start/end time in 24-hour HH:mm form '
            'with the end after the start.';
        break;
      }
      if (meetingRoom.length > sectionMeetingRoomMaxLength) {
        meetingRoomError =
            'Meeting rooms are limited to $sectionMeetingRoomMaxLength '
            'characters.';
        break;
      }
      slots.add(
        CreateSectionScheduleSlot(
          day: row.day,
          startTime: start,
          endTime: end,
          room: meetingRoom.isEmpty ? null : meetingRoom,
          roomId: row.roomValue.roomId,
        ),
      );
    }
    if (scheduleError == null && slots.isEmpty) {
      scheduleError = 'Add at least one class meeting.';
    }
    scheduleError ??= weeklyScheduleIssue([
      for (final slot in slots)
        (day: slot.day, startTime: slot.startTime, endTime: slot.endTime),
    ]);
    setState(() {
      _subjectError = subject == null ? 'Choose a subject.' : null;
      _sectionError = section.isEmpty
          ? 'Enter the section label.'
          : section.length > sectionLabelMaxLength
          ? 'Sections are limited to $sectionLabelMaxLength characters.'
          : null;
      _courseError = course.isEmpty
          ? 'Choose the section course.'
          : course.length > sectionCourseMaxLength
          ? 'Course codes are limited to $sectionCourseMaxLength characters.'
          : null;
      _roomError = room.isEmpty
          ? 'Enter the default room.'
          : room.length > sectionRoomMaxLength
          ? 'Rooms are limited to $sectionRoomMaxLength characters.'
          : null;
      _scheduleError = scheduleError ?? meetingRoomError;
      _error = null;
    });
    if (_subjectError != null ||
        _sectionError != null ||
        _courseError != null ||
        _roomError != null ||
        _scheduleError != null) {
      return;
    }
    setState(() => _submitting = true);
    try {
      final created = await ref
          .read(sectionsApiProvider)
          .createSection(
            CreateSectionInput(
              subjectId: subject!.id,
              section: section,
              course: course,
              room: room,
              roomId: _roomValue.roomId,
              schedule: slots,
              semester: _semester,
            ),
          );
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Section ${created.section} created.',
        tone: CampusToastTone.success,
      );
      context.pushReplacement('/faculty/sections/${created.id}');
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() => _error = error.message);
    } catch (error) {
      if (!mounted) return;
      setState(() => _error = 'Unable to create the section: $error');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final subject = _subject;
    if (ref.watch(scheduleAdminManagedProvider).value ?? false) {
      return const FacultyScaffold(
        title: 'New section',
        showDefaultActions: false,
        body: FacultyPageBody(child: ManagedByOfficeNotice()),
      );
    }
    return FacultyScaffold(
      title: 'New section',
      subtitle: subject == null ? null : '${subject.name} · ${subject.code}',
      showDefaultActions: false,
      body: _loading
          ? const FacultyLoading(label: 'Loading subject.')
          : FacultyPageBody(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (subject == null) ...[
                    CampusCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Text(
                            'Subject',
                            style: Theme.of(context).textTheme.labelLarge
                                ?.copyWith(fontWeight: FontWeight.w600),
                          ),
                          const SizedBox(height: 6),
                          InkWell(
                            key: const ValueKey('section-subject-picker'),
                            onTap: _pickSubject,
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 10,
                                vertical: 12,
                              ),
                              decoration: BoxDecoration(
                                border: Border.all(color: tokens.borderSubtle),
                                color: tokens.surface,
                              ),
                              child: Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      'Pick a subject from the catalog…',
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodyMedium
                                          ?.copyWith(color: tokens.muted),
                                    ),
                                  ),
                                  Icon(
                                    Icons.expand_more,
                                    size: 20,
                                    color: tokens.muted,
                                  ),
                                ],
                              ),
                            ),
                          ),
                          Text(
                            'The catalog lists every active subject. New '
                            'subjects are reviewed by the super admin.',
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.muted),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                  ],
                  CampusCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          'Course',
                          style: Theme.of(context).textTheme.labelLarge
                              ?.copyWith(fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 6),
                        InkWell(
                          onTap: _pickCourse,
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 12,
                            ),
                            decoration: BoxDecoration(
                              border: Border.all(color: tokens.borderSubtle),
                              color: tokens.surface,
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    _courseSelection.isEmpty
                                        ? 'Select a course…'
                                        : _courseSelection == customCourseOption
                                        ? 'Other — specify manually'
                                        : '$_courseSelection — '
                                              '${campusCourseName(_courseSelection)}',
                                    style: Theme.of(context)
                                        .textTheme
                                        .bodyMedium
                                        ?.copyWith(
                                          color: _courseSelection.isEmpty
                                              ? tokens.muted
                                              : tokens.onSurface,
                                        ),
                                  ),
                                ),
                                Icon(
                                  Icons.expand_more,
                                  size: 20,
                                  color: tokens.muted,
                                ),
                              ],
                            ),
                          ),
                        ),
                        if (_courseSelection == customCourseOption) ...[
                          const SizedBox(height: 10),
                          CampusTextField(
                            key: const ValueKey('section-custom-course'),
                            controller: _customCourse,
                            label: 'Custom course code',
                            hint: 'e.g. BSIT',
                            helperText:
                                'Up to $sectionCourseMaxLength characters.',
                            onChanged: (_) {
                              if (_courseError != null) {
                                setState(() => _courseError = null);
                              }
                            },
                          ),
                        ],
                        if (_courseError != null) ...[
                          const SizedBox(height: 6),
                          Text(
                            _courseError!,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(
                                  color: Theme.of(context).colorScheme.error,
                                ),
                          ),
                        ],
                        const SizedBox(height: 12),
                        Text(
                          'The course is shown wherever the section is '
                          'identified (`Section 4-1 · BSIT`).',
                          style: Theme.of(
                            context,
                          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  CampusCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        CampusTextField(
                          controller: _section,
                          label: 'Section',
                          hint: 'e.g. A',
                          errorText: _sectionError,
                          maxLength: sectionLabelMaxLength,
                        ),
                        const SizedBox(height: 12),
                        RoomPickerField(
                          key: const ValueKey('section-default-room'),
                          label: 'Default room',
                          value: _roomValue,
                          onChanged: (value) => setState(() {
                            _roomValue = value;
                            _roomError = null;
                          }),
                          maxLength: sectionRoomMaxLength,
                        ),
                        if (_roomError != null) ...[
                          const SizedBox(height: 6),
                          Text(
                            _roomError!,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(
                                  color: Theme.of(context).colorScheme.error,
                                ),
                          ),
                        ],
                        const SizedBox(height: 12),
                        FacultyDropdown<String>(
                          label: 'Semester',
                          value: _semester,
                          hint: 'Select semester',
                          items: [
                            for (final semester in semesterOptions)
                              DropdownMenuItem<String>(
                                value: semester,
                                child: Text(
                                  semester,
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                          ],
                          onChanged: (value) {
                            if (value == null) return;
                            setState(() => _semester = value);
                          },
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  CampusCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                'Schedule',
                                style: Theme.of(context).textTheme.titleSmall
                                    ?.copyWith(fontWeight: FontWeight.w600),
                              ),
                            ),
                            TextButton.icon(
                              onPressed: _addScheduleRow,
                              icon: const Icon(Icons.add, size: 16),
                              label: const Text('Add'),
                            ),
                          ],
                        ),
                        for (
                          var index = 0;
                          index < _schedule.length;
                          index += 1
                        )
                          Padding(
                            padding: const EdgeInsets.only(top: 8),
                            child: _ScheduleRowEditor(
                              row: _schedule[index],
                              rowIndex: index,
                              onDayChanged: (day) =>
                                  setState(() => _schedule[index].day = day),
                              onTimeChanged: () => setState(() {}),
                              onRoomChanged: (value) => setState(
                                () => _schedule[index].roomValue = value,
                              ),
                              onRemove: _schedule.length == 1
                                  ? null
                                  : () => setState(() {
                                      _schedule.removeAt(index).dispose();
                                    }),
                            ),
                          ),
                        if (_scheduleError != null) ...[
                          const SizedBox(height: 8),
                          Text(
                            _scheduleError!,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(
                                  color: Theme.of(context).colorScheme.error,
                                ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),
                  FormProblems(problems: [?_error, ?_subjectError]),
                  CampusButton(
                    label: 'Create section',
                    icon: Icons.add,
                    loading: _submitting,
                    onPressed: _submitting ? null : _submit,
                  ),
                ],
              ),
            ),
    );
  }
}

/// Searchable course catalog picker (Bug 2): the full unfiltered list was an
/// unsearchable full-screen sheet. The search field filters by program code
/// and name live, department group headers survive filtering, and the
/// "Other — specify manually" escape hatch stays reachable at the bottom.
class _CoursePickerSheet extends StatefulWidget {
  const _CoursePickerSheet({required this.selectedCode});

  final String selectedCode;

  @override
  State<_CoursePickerSheet> createState() => _CoursePickerSheetState();
}

class _CoursePickerSheetState extends State<_CoursePickerSheet> {
  final TextEditingController _search = TextEditingController();
  String _query = '';

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  List<CampusCourseGroup> get _filteredGroups {
    final needle = _query.trim().toLowerCase();
    final groups = campusCoursesByDepartment();
    if (needle.isEmpty) return groups;
    return <CampusCourseGroup>[
      for (final group in groups)
        CampusCourseGroup(
          department: group.department,
          courses: <CampusCourse>[
            for (final course in group.courses)
              if (course.code.toLowerCase().contains(needle) ||
                  course.name.toLowerCase().contains(needle))
                course,
          ],
        ),
    ]..removeWhere((group) => group.courses.isEmpty);
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final groups = _filteredGroups;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: [
        CampusTextField(
          key: const ValueKey('course-search'),
          controller: _search,
          label: 'Search',
          hint: 'Program code or name, e.g. BSIT',
          prefixIcon: Icons.search,
          onChanged: (value) => setState(() => _query = value),
        ),
        const SizedBox(height: 8),
        if (groups.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Text(
              'No catalog course matches "$_query". '
              'Use "Other — specify manually" below.',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.muted),
            ),
          )
        else
          for (final group in groups) ...[
            Padding(
              padding: const EdgeInsets.only(top: 8, bottom: 4),
              child: Text(
                group.department.toUpperCase(),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.muted,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.6,
                ),
              ),
            ),
            for (final course in group.courses)
              ListTile(
                key: ValueKey('course-option-${course.code}'),
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text('${course.code} — ${course.name}'),
                trailing: widget.selectedCode == course.code
                    ? const Icon(Icons.check)
                    : null,
                onTap: () => Navigator.of(context).pop(course.code),
              ),
          ],
        const Divider(height: 20),
        ListTile(
          key: const ValueKey('course-option-custom'),
          dense: true,
          contentPadding: EdgeInsets.zero,
          leading: const Icon(Icons.edit_outlined, size: 18),
          title: const Text('Other — specify manually'),
          trailing: widget.selectedCode == customCourseOption
              ? const Icon(Icons.check)
              : null,
          onTap: () => Navigator.of(context).pop(customCourseOption),
        ),
      ],
    );
  }
}

class _ScheduleRowEditor extends StatelessWidget {
  const _ScheduleRowEditor({
    required this.row,
    required this.rowIndex,
    required this.onDayChanged,
    required this.onTimeChanged,
    required this.onRoomChanged,
    this.onRemove,
  });

  final _ScheduleRow row;

  /// Stable per-row identity for widget keys (two rows may share a weekday).
  final int rowIndex;
  final ValueChanged<String> onDayChanged;
  final VoidCallback onTimeChanged;
  final ValueChanged<RoomValue> onRoomChanged;
  final VoidCallback? onRemove;

  static const List<String> _days = <String>[
    'Mon',
    'Tue',
    'Wed',
    'Thu',
    'Fri',
    'Sat',
    'Sun',
  ];

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(border: Border.all(color: tokens.borderSubtle)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Expanded(
                child: DropdownButtonFormField<String>(
                  initialValue: row.day,
                  isExpanded: true,
                  decoration: const InputDecoration(
                    labelText: 'Day',
                    isDense: true,
                  ),
                  items: [
                    for (final day in _days)
                      DropdownMenuItem<String>(value: day, child: Text(day)),
                  ],
                  onChanged: (value) {
                    if (value != null) onDayChanged(value);
                  },
                ),
              ),
              if (onRemove != null)
                IconButton(
                  tooltip: 'Remove meeting',
                  onPressed: onRemove,
                  icon: const Icon(Icons.delete_outline, size: 20),
                ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: row.start,
                  keyboardType: TextInputType.datetime,
                  onChanged: (_) => onTimeChanged(),
                  decoration: const InputDecoration(
                    labelText: 'Start (HH:mm)',
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: row.end,
                  keyboardType: TextInputType.datetime,
                  onChanged: (_) => onTimeChanged(),
                  decoration: const InputDecoration(
                    labelText: 'End (HH:mm)',
                    isDense: true,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          RoomPickerField(
            key: ValueKey('section-meeting-room-$rowIndex'),
            label: 'Room for this meeting (optional)',
            value: row.roomValue,
            onChanged: onRoomChanged,
            // The candidate window is this meeting's next occurrence, so the
            // availability chip reflects the first time the row would run.
            date: nextOccurrenceDate(row.day),
            startTime: row.start.text,
            endTime: row.end.text,
            maxLength: sectionMeetingRoomMaxLength,
          ),
        ],
      ),
    );
  }
}
