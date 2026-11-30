import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import '../data/session_wizard.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/geofence_map.dart';
import 'widgets/meeting_fields.dart';
import 'widgets/reserve_room_tile.dart';
import 'widgets/room_picker.dart';
import 'widgets/room_taken_dialog.dart';

class _BulkEdit {
  _BulkEdit({
    required this.day,
    required String startTime,
    required String endTime,
    this.selected = true,
  }) : start = TextEditingController(text: startTime),
       end = TextEditingController(text: endTime);

  String day;
  bool selected;
  final TextEditingController start;
  final TextEditingController end;

  BulkSlotRow toRow() => BulkSlotRow(
    day: day,
    startTime: start.text.trim(),
    endTime: end.text.trim(),
    selected: selected,
  );

  void dispose() {
    start.dispose();
    end.dispose();
  }
}

/// Create one session or a recurring bulk set.
class SessionCreateScreen extends ConsumerStatefulWidget {
  const SessionCreateScreen({
    super.key,
    this.initialSectionId,
    this.initialSubjectId,
  });

  final String? initialSectionId;

  /// Used when the form is opened from a subject without a particular section.
  final String? initialSubjectId;

  @override
  ConsumerState<SessionCreateScreen> createState() =>
      _SessionCreateScreenState();
}

class _SessionCreateScreenState extends ConsumerState<SessionCreateScreen> {
  bool _loading = true;
  String? _error;
  bool _submitting = false;
  // Set by the first press of the button; from then on missing choices are listed.
  bool _attempted = false;

  List<Subject> _subjects = const <Subject>[];
  List<Section> _sections = const <Section>[];
  List<Session> _existingSessions = const <Session>[];

  String _subjectId = '';
  String _sectionId = '';
  SessionMode _mode = SessionMode.inPerson;
  bool _bulkMode = false;
  bool _isRescheduled = false;

  final TextEditingController _date = TextEditingController();
  final TextEditingController _start = TextEditingController(text: '09:00');
  final TextEditingController _end = TextEditingController(text: '10:30');
  final TextEditingController _bulkStart = TextEditingController();
  final TextEditingController _bulkEnd = TextEditingController();
  final TextEditingController _qrValidity = TextEditingController(text: '5');
  final TextEditingController _grace = TextEditingController(text: '15');

  /// Catalog room link + display snapshot for the room field (W6).
  RoomValue _roomValue = const RoomValue();

  /// What the picker last reported about the resolved room's occupancy; a
  /// reservation found there stops the submit.
  RoomAvailabilityInfo _roomAvailability = const RoomAvailabilityInfo.idle();
  bool _reserveRoom = true;

  final TextEditingController _meetingLink = TextEditingController();
  final TextEditingController _platform = TextEditingController();

  /// A listed room, picked or typed by its code, is the only kind to reserve.
  bool get _catalogRoom =>
      _roomValue.roomId != null || _roomAvailability.room != null;

  List<_BulkEdit> _bulkEdits = <_BulkEdit>[];
  String _slotSelection = customSlotValue;

  double _latitude = defaultCampusLatitude;
  double _longitude = defaultCampusLongitude;
  double _radius = 40;

  @override
  void initState() {
    super.initState();
    _date.text = formatCampusDate();
    _bulkStart.text = formatCampusDate();
    final today = DateTime.now();
    _bulkEnd.text = formatDate(
      DateTime(today.year, today.month + 4, today.day),
    );
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    for (final controller in <TextEditingController>[
      _date,
      _start,
      _end,
      _bulkStart,
      _bulkEnd,
      _qrValidity,
      _grace,
      _meetingLink,
      _platform,
    ]) {
      controller.dispose();
    }
    _disposeBulkEdits();
    super.dispose();
  }

  void _disposeBulkEdits() {
    for (final row in _bulkEdits) {
      row.dispose();
    }
    _bulkEdits = <_BulkEdit>[];
  }

  Future<void> _load() async {
    final user = ref.read(sessionProvider).user;
    if (user == null) return;
    setState(() {
      _loading = _sections.isEmpty;
      _error = null;
    });
    try {
      final results = await Future.wait<Object>(<Future<Object>>[
        ref.read(subjectsApiProvider).getSubjects(),
        ref.read(sectionsApiProvider).getSections(),
        ref.read(settingsApiProvider).getSettings(),
      ]);
      if (!mounted) return;
      final subjects = results[0] as List<Subject>;
      final sections = (results[1] as List<Section>)
          .where((section) => section.teacherId == user.id)
          .toList(growable: false);
      final settings = results[2] as List<AppSetting>;
      final values = <String, String>{
        for (final setting in settings) setting.key: setting.value,
      };
      int? readInt(String key, int min, int max) {
        final parsed = int.tryParse(values[key]?.trim() ?? '');
        if (parsed == null || parsed < min || parsed > max) return null;
        return parsed;
      }

      final radius = readInt('default_geofence_radius_meters', 10, 500);
      final validity = readInt('default_qr_validity_minutes', 1, 15);
      final grace = readInt('default_grace_period_minutes', 0, 60);
      _radius = radius?.toDouble() ?? _radius;
      _qrValidity.text = '${validity ?? 5}';
      _grace.text = '${grace ?? 15}';

      setState(() {
        _subjects = subjects;
        _sections = sections;
        _loading = false;
      });
      final initial = widget.initialSectionId;
      final match = sections.where((section) => section.id == initial);
      if (match.isNotEmpty) {
        _selectSection(match.first);
        return;
      }
      final subjectId = widget.initialSubjectId;
      if (subjectId == null) return;
      final ofSubject = sections.where(
        (section) => section.subjectId == subjectId,
      );
      if (ofSubject.length == 1) {
        _selectSection(ofSubject.first);
      } else if (ofSubject.isNotEmpty) {
        _onSubjectChanged(subjectId);
      }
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
        _error = 'Unable to load the wizard: $error';
      });
    }
  }

  Section? get _section {
    for (final candidate in _sections) {
      if (candidate.id == _sectionId) return candidate;
    }
    return null;
  }

  List<SessionSlot> get _scheduleSlots => scheduleSlotsForSection(_section);

  Future<void> _selectSection(Section section) async {
    final previous = _section;
    if (previous?.id == section.id) return;
    setState(() {
      _subjectId = section.subjectId;
      _sectionId = section.id;
      _roomValue = RoomValue(room: section.room);
      _isRescheduled = false;
      final slots = scheduleSlotsForSection(section);
      _slotSelection = slots.isEmpty
          ? customSlotValue
          : defaultSlotSelection(slots, _date.text);
      final pick = applySlotPick(schedule: slots, selection: _slotSelection);
      if (pick != null) {
        _start.text = pick.startTime;
        _end.text = pick.endTime;
        if (pick.room != null && pick.room!.isNotEmpty) {
          _roomValue = RoomValue(room: pick.room!);
        }
      }
      _disposeBulkEdits();
      _bulkEdits = [
        for (final row in buildBulkRows(slots, section.room))
          _BulkEdit(
            day: row.day,
            startTime: row.startTime,
            endTime: row.endTime,
            selected: row.selected,
          ),
      ];
      _error = null;
    });
    await _loadExistingSessions(section.id);
  }

  Future<void> _loadExistingSessions(String sectionId) async {
    try {
      final sessions = await ref
          .read(sessionsApiProvider)
          .getSessions(sectionId: sectionId);
      if (!mounted || _sectionId != sectionId) return;
      setState(() => _existingSessions = sessions);
    } catch (_) {
      if (!mounted) return;
      setState(() => _existingSessions = const <Session>[]);
    }
  }

  void _onSubjectChanged(String? subjectId) {
    if (subjectId == null) return;
    setState(() {
      _subjectId = subjectId;
      _sectionId = '';
      _existingSessions = const <Session>[];
      _disposeBulkEdits();
      _bulkEdits = <_BulkEdit>[];
    });
  }

  void _onDateChanged(String value) {
    setState(() {
      _date.text = value;
      final section = _section;
      if (section == null) return;
      final slots = scheduleSlotsForSection(section);
      if (slots.isEmpty) return;
      final selection = slotSelectionForDate(slots, value);
      _slotSelection = selection;
      final pick = applySlotPick(schedule: slots, selection: selection);
      if (pick != null) {
        _start.text = pick.startTime;
        _end.text = pick.endTime;
        if (pick.room != null && pick.room!.isNotEmpty) {
          _roomValue = RoomValue(room: pick.room!);
        }
      }
    });
  }

  void _onSlotChanged(String? selection) {
    if (selection == null) return;
    setState(() {
      _slotSelection = selection;
      final pick = applySlotPick(
        schedule: _scheduleSlots,
        selection: selection,
      );
      if (pick == null) return;
      _date.text = pick.date;
      _start.text = pick.startTime;
      _end.text = pick.endTime;
      if (pick.room != null && pick.room!.isNotEmpty) {
        _roomValue = RoomValue(room: pick.room!);
      }
    });
  }

  List<BulkSlotRow> get _bulkRows => [
    for (final row in _bulkEdits) row.toRow(),
  ];

  String? get _duplicateDate {
    final duplicate = duplicateSessionOnDate(_existingSessions, _date.text);
    if (duplicate == null || _isRescheduled) return null;
    return 'A session already exists on ${_date.text} '
        '(${formatTime(duplicate.startTime)} – ${formatTime(duplicate.endTime)}). '
        'Tick “make-up session” below to create an additional one.';
  }

  List<String> get _bulkConflicts => bulkConflictingDates(
    rows: _bulkRows,
    startDate: _bulkStart.text.trim(),
    endDate: _bulkEnd.text.trim(),
    existingDates: _existingSessions.map((session) => session.date).toSet(),
  );

  bool _validDate(String value) => parseCampusDate(value) != null;

  String? get _timeIssue =>
      sessionTimeIssue(_start.text.trim(), _end.text.trim());

  String? get _qrIssue =>
      rangeIssue(_qrValidity.text, minQrValidityMinutes, maxQrValidityMinutes);

  String? get _graceIssue =>
      rangeIssue(_grace.text, minGracePeriodMinutes, maxGracePeriodMinutes);

  String? _dateIssue(String value) {
    if (!_validDate(value)) return 'Choose a date.';
    if (value.compareTo(formatCampusDate()) < 0) {
      return 'The date cannot be in the past.';
    }
    return null;
  }

  /// Everything that stops the form, in the order the fields appear.
  List<String> get _problems {
    final problems = <String>[];
    if (_subjectId.isEmpty) {
      problems.add('Choose a subject.');
    } else if (_section == null) {
      problems.add('Choose a section.');
    }
    if (_bulkMode) {
      final first = _bulkStart.text.trim();
      final last = _bulkEnd.text.trim();
      final firstIssue = _dateIssue(first);
      if (firstIssue != null) {
        problems.add('First date: $firstIssue');
      } else if (!_validDate(last)) {
        problems.add('Last date: Choose a date.');
      } else if (last.compareTo(first) < 0) {
        problems.add('The last date must be on or after the first date.');
      } else if (parseCampusDate(
            last,
          )!.difference(parseCampusDate(first)!).inDays >
          366) {
        problems.add('Recurring sessions are limited to one year.');
      }
      if (_section != null) {
        final selected = _bulkRows.where((row) => row.selected).toList();
        if (selected.isEmpty) {
          problems.add('Select at least one class meeting.');
        }
        for (final row in selected) {
          final issue = sessionTimeIssue(row.startTime, row.endTime);
          if (issue != null) problems.add('${row.day}: $issue');
        }
        if (_bulkConflicts.isNotEmpty) {
          problems.add(
            '${_bulkConflicts.length} date(s) already have a session for this '
            'section (${_bulkConflicts.take(3).join(', ')}). Remove them or '
            'choose a different range.',
          );
        }
      }
    } else {
      final dateIssue = _dateIssue(_date.text.trim());
      if (dateIssue != null) problems.add(dateIssue);
      final timeIssue = _timeIssue;
      if (timeIssue != null) problems.add(timeIssue);
      final duplicate = _duplicateDate;
      if (duplicate != null) problems.add(duplicate);
    }
    if (_mode == SessionMode.inPerson) {
      if (_qrIssue != null) problems.add('QR validity: $_qrIssue');
      if (_graceIssue != null) problems.add('Grace period: $_graceIssue');
    } else {
      final linkIssue = meetingLinkIssue(_meetingLink.text);
      if (linkIssue != null) problems.add(linkIssue);
    }
    return problems;
  }

  /// A time another professor reserved is shown before the request goes out;
  /// the server refuses it again if someone reserved it in between.
  Future<void> _submit() async {
    if (_submitting) return;
    final user = ref.read(sessionProvider).user;
    final section = _section;
    final subject = _subjects.where((item) => item.id == _subjectId);
    if (user == null || section == null || subject.isEmpty) {
      setState(() => _error = 'Choose a subject and section first.');
      return;
    }
    setState(() {
      _attempted = true;
      _error = null;
    });
    if (_problems.isNotEmpty) return;
    // Online sessions keep their defaults; the fields are only for in-person.
    final inPerson = _mode == SessionMode.inPerson;
    final qrValidity = inPerson ? int.parse(_qrValidity.text.trim()) : 5;
    final grace = inPerson ? int.parse(_grace.text.trim()) : 15;
    final reserveRoom = _catalogRoom ? _reserveRoom : null;
    final geofence = inPerson
        ? GeofenceConfig(
            latitude: _latitude,
            longitude: _longitude,
            radiusMeters: _radius,
          )
        : null;

    if (inPerson) {
      final conflicts = _bulkMode
          ? await _bulkPreflightConflicts(section)
          : _roomAvailability.isBlocked
          ? occupantConflicts(
              occupants: _roomAvailability.result?.occupants ?? const [],
              roomId: _roomAvailability.room?.id ?? '',
              roomCode: _roomAvailability.room?.code ?? _roomValue.room,
              date: _date.text.trim(),
            )
          : const <RoomOverlapConflict>[];
      if (!mounted) return;
      if (conflicts.isNotEmpty) {
        await _showTaken(conflicts);
        return;
      }
    }

    setState(() {
      _error = null;
      _submitting = true;
    });
    try {
      if (_bulkMode) {
        final rows = _bulkRows;
        final input = buildBulkSessionInput(
          section: section,
          subjectName: subject.first.name,
          startDate: _bulkStart.text.trim(),
          endDate: _bulkEnd.text.trim(),
          rows: rows,
          teacherId: user.id,
          mode: _mode,
          room: _roomValue.room.trim().isEmpty ? null : _roomValue.room.trim(),
          roomId: _roomValue.roomId,
          reserveRoom: reserveRoom,
          onlinePlatform: _platform.text,
          meetingLink: _meetingLink.text,
          qrValidityMinutes: qrValidity,
          gracePeriodMinutes: grace,
          geofence: geofence,
        );
        final created = await ref
            .read(sessionsApiProvider)
            .createBulkSessions(input);
        if (!mounted) return;
        CampusToast.showIn(
          context,
          '${created.length} session(s) created.',
          tone: CampusToastTone.success,
        );
        context.go('/faculty/sessions');
        return;
      }

      final date = _date.text.trim();
      final duplicate = duplicateSessionOnDate(_existingSessions, date);
      final input = buildSingleSessionInput(
        section: section,
        subjectName: subject.first.name,
        date: date,
        startTime: _start.text.trim(),
        endTime: _end.text.trim(),
        teacherId: user.id,
        mode: _mode,
        room: _roomValue.room.trim().isEmpty ? null : _roomValue.room.trim(),
        roomId: _roomValue.roomId,
        reserveRoom: reserveRoom,
        onlinePlatform: _platform.text,
        meetingLink: _meetingLink.text,
        qrValidityMinutes: qrValidity,
        gracePeriodMinutes: grace,
        geofence: geofence,
        isRescheduled: _isRescheduled && duplicate != null,
        rescheduledFromDate: duplicate?.date,
        originalScheduleTime: duplicate == null
            ? null
            : '${duplicate.startTime}-${duplicate.endTime}',
        originalRoom: duplicate?.room,
      );
      final created = await ref.read(sessionsApiProvider).createSession(input);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Session created. Open the cockpit to arm the QR.',
        tone: CampusToastTone.success,
      );
      context.pushReplacement('/faculty/sessions/${created.id}');
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      final conflicts = error.conflicts ?? const <RoomOverlapConflict>[];
      if (error.isRoomConflict && conflicts.isNotEmpty) {
        setState(() => _submitting = false);
        await _showTaken(conflicts);
        return;
      }
      setState(() => _error = error.message);
    } catch (error) {
      if (mounted) setState(() => _error = 'Unable to create: $error');
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _showTaken(List<RoomOverlapConflict> conflicts) =>
      showRoomTakenDialog(
        context,
        roomCode: _roomAvailability.room?.code ?? _roomValue.room,
        conflicts: conflicts,
      );

  /// Bulk preflight over the generated occurrence windows (deduped, ≤40).
  /// A failure is advisory only: an empty list lets submit proceed and the
  /// server re-checks authoritatively.
  Future<List<RoomOverlapConflict>> _bulkPreflightConflicts(
    Section section,
  ) async {
    final room = _roomAvailability.room;
    if (room == null) return const <RoomOverlapConflict>[];
    final windows = bulkAvailabilityWindows(
      _bulkRows,
      _bulkStart.text.trim(),
      _bulkEnd.text.trim(),
    );
    if (windows.isEmpty) return const <RoomOverlapConflict>[];
    try {
      final results = await ref
          .read(roomsApiProvider)
          .checkAvailability(
            windows,
            roomId: room.id,
            excludeSectionId: section.id,
          );
      if (!mounted) return const <RoomOverlapConflict>[];
      return conflictsFromWindowResults(
        results,
        roomId: room.id,
        roomCode: room.code,
      );
    } catch (_) {
      return const <RoomOverlapConflict>[];
    }
  }

  Future<void> _pickDate(
    TextEditingController controller,
    ValueChanged<String> onPicked,
  ) async {
    // FLF-06: 2020 allowed creating a class meeting years in the past.
    final parsed = parseCampusDate(controller.text);
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    final picked = await showDatePicker(
      context: context,
      initialDate: parsed == null || parsed.isBefore(today) ? today : parsed,
      firstDate: today,
      lastDate: DateTime(2035),
    );
    if (picked == null) return;
    onPicked(formatDate(picked));
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final subjectSections = _sections
        .where(
          (candidate) =>
              _subjectId.isEmpty || candidate.subjectId == _subjectId,
        )
        .toList(growable: false);
    final slots = _scheduleSlots;
    final bulkCount = _bulkMode
        ? countSlotOccurrences(
            _bulkRows,
            _bulkStart.text.trim(),
            _bulkEnd.text.trim(),
          )
        : 0;
    final conflicts = _bulkMode ? _bulkConflicts : const <String>[];

    return FacultyScaffold(
      title: 'New session',
      subtitle: _bulkMode ? 'Recurring sessions' : 'Single class meeting',
      showDefaultActions: false,
      body: _loading
          ? const FacultyLoading(label: 'Loading the wizard.')
          : FacultyPageBody(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  CampusCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        FacultyTabs(
                          labels: const ['In person', 'Online'],
                          selectedIndex: _mode == SessionMode.inPerson ? 0 : 1,
                          onSelected: (index) => setState(() {
                            _mode = index == 0
                                ? SessionMode.inPerson
                                : SessionMode.online;
                          }),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          modeHint(_mode),
                          style: Theme.of(
                            context,
                          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                        ),
                        const SizedBox(height: 12),
                        FacultyDropdown<String>(
                          label: 'Subject',
                          hint: 'Choose a subject',
                          value: _subjectId.isEmpty ? null : _subjectId,
                          items: [
                            for (final subject in _subjects)
                              DropdownMenuItem<String>(
                                value: subject.id,
                                child: Text(
                                  '${subject.name} (${subject.code})',
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                          ],
                          onChanged: _onSubjectChanged,
                        ),
                        const SizedBox(height: 12),
                        FacultyDropdown<String>(
                          label: 'Section',
                          hint: _subjectId.isEmpty
                              ? 'Choose a subject first'
                              : 'Choose a section',
                          value: _sectionId.isEmpty ? null : _sectionId,
                          enabled: _subjectId.isNotEmpty,
                          items: [
                            for (final candidate in subjectSections)
                              DropdownMenuItem<String>(
                                value: candidate.id,
                                child: Text(
                                  '${formatSectionHeading(section: candidate.section, course: candidate.course)} · '
                                  '${candidate.schedule.map((day) => day.day.wire).join('/')}',
                                  overflow: TextOverflow.ellipsis,
                                ),
                              ),
                          ],
                          onChanged: (value) {
                            if (value == null) return;
                            final match = _sections.where(
                              (candidate) => candidate.id == value,
                            );
                            if (match.isNotEmpty) _selectSection(match.first);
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
                                'Session window',
                                style: Theme.of(context).textTheme.titleSmall
                                    ?.copyWith(fontWeight: FontWeight.w600),
                              ),
                            ),
                            TextButton.icon(
                              onPressed: () => setState(() {
                                _bulkMode = !_bulkMode;
                                _error = null;
                              }),
                              icon: Icon(
                                _bulkMode
                                    ? Icons.looks_one_outlined
                                    : Icons.repeat,
                                size: 16,
                              ),
                              label: Text(_bulkMode ? 'Single' : 'Recurring'),
                            ),
                          ],
                        ),
                        if (!_bulkMode) ...[
                          _DateField(
                            label: 'Date',
                            controller: _date,
                            onChanged: _onDateChanged,
                            onPick: () => _pickDate(_date, _onDateChanged),
                          ),
                          const SizedBox(height: 10),
                          if (slots.isNotEmpty)
                            FacultyDropdown<String>(
                              label: 'Class meeting',
                              hint: 'Choose a meeting',
                              value: _slotSelection,
                              items: [
                                for (
                                  var index = 0;
                                  index < slots.length;
                                  index += 1
                                )
                                  DropdownMenuItem<String>(
                                    value: '$index',
                                    child: Text(
                                      slotLabel(slots[index]),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                const DropdownMenuItem<String>(
                                  value: customSlotValue,
                                  child: Text('Custom / make-up time'),
                                ),
                              ],
                              onChanged: _onSlotChanged,
                            ),
                          if (slots.isNotEmpty) const SizedBox(height: 10),
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: CampusTimeField(
                                  controller: _start,
                                  label: 'Start (HH:mm)',
                                  onChanged: (_) => setState(() {}),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: CampusTimeField(
                                  controller: _end,
                                  label: 'End (HH:mm)',
                                  onChanged: (_) => setState(() {}),
                                ),
                              ),
                            ],
                          ),
                          if (_timeIssue != null) _FieldError(_timeIssue!),
                          const SizedBox(height: 10),
                          if (_mode == SessionMode.inPerson)
                            RoomPickerField(
                              key: const ValueKey('session-room'),
                              label: 'Room (optional)',
                              value: _roomValue,
                              onChanged: (value) =>
                                  setState(() => _roomValue = value),
                              onAvailabilityChange: (info) =>
                                  setState(() => _roomAvailability = info),
                              date: _date.text,
                              startTime: _start.text,
                              endTime: _end.text,
                              excludeSectionId: _sectionId.isEmpty
                                  ? null
                                  : _sectionId,
                              maxLength: sessionRoomMaxLength,
                            ),
                          if (_mode == SessionMode.inPerson) ...[
                            const SizedBox(height: 10),
                            ReserveRoomTile(
                              value: _reserveRoom,
                              catalogRoom: _catalogRoom,
                              onChanged: (value) =>
                                  setState(() => _reserveRoom = value),
                            ),
                          ] else
                            MeetingFields(
                              link: _meetingLink,
                              platform: _platform,
                              onChanged: () => setState(() {}),
                              hint:
                                  'You can add or change it later on the class '
                                  'page. Enrolled students get a Join class '
                                  'button.',
                            ),
                          if (_duplicateDate != null) ...[
                            const SizedBox(height: 10),
                            CampusCard(
                              borderColor: tokens.gold,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    _duplicateDate!,
                                    style: Theme.of(
                                      context,
                                    ).textTheme.bodySmall,
                                  ),
                                  CheckboxListTile(
                                    contentPadding: EdgeInsets.zero,
                                    dense: true,
                                    value: _isRescheduled,
                                    onChanged: (value) => setState(
                                      () => _isRescheduled = value ?? false,
                                    ),
                                    title: const Text(
                                      'Create as a make-up / rescheduled session',
                                    ),
                                    controlAffinity:
                                        ListTileControlAffinity.leading,
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ] else ...[
                          Row(
                            children: [
                              Expanded(
                                child: _DateField(
                                  label: 'First date',
                                  controller: _bulkStart,
                                  onChanged: (_) => setState(() {}),
                                  onPick: () => _pickDate(
                                    _bulkStart,
                                    (value) => setState(() {}),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: _DateField(
                                  label: 'Last date',
                                  controller: _bulkEnd,
                                  onChanged: (_) => setState(() {}),
                                  onPick: () => _pickDate(
                                    _bulkEnd,
                                    (value) => setState(() {}),
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          if (_mode == SessionMode.inPerson)
                            RoomPickerField(
                              key: const ValueKey('session-room-bulk'),
                              label: 'Room (optional)',
                              value: _roomValue,
                              onChanged: (value) =>
                                  setState(() => _roomValue = value),
                              onAvailabilityChange: (info) =>
                                  setState(() => _roomAvailability = info),
                              // No single window in bulk mode: the preflight
                              // checks every generated occurrence instead.
                              excludeSectionId: _sectionId.isEmpty
                                  ? null
                                  : _sectionId,
                              maxLength: sessionRoomMaxLength,
                            ),
                          if (_mode == SessionMode.inPerson) ...[
                            const SizedBox(height: 10),
                            ReserveRoomTile(
                              value: _reserveRoom,
                              catalogRoom: _catalogRoom,
                              recurring: true,
                              onChanged: (value) =>
                                  setState(() => _reserveRoom = value),
                            ),
                          ] else
                            MeetingFields(
                              link: _meetingLink,
                              platform: _platform,
                              onChanged: () => setState(() {}),
                              hint:
                                  'Used for every class created here. You can '
                                  'change one class later.',
                            ),
                          const SizedBox(height: 10),
                          if (_bulkEdits.isEmpty)
                            Text(
                              'Choose a section with a schedule to build the '
                              'recurring meetings.',
                              style: Theme.of(context).textTheme.bodySmall
                                  ?.copyWith(color: tokens.muted),
                            )
                          else
                            for (final row in _bulkEdits) ...[
                              _BulkRowEditor(
                                row: row,
                                onChanged: () => setState(() {}),
                              ),
                              const SizedBox(height: 8),
                            ],
                          CampusCard(
                            child: Text(
                              '$bulkCount session(s) will be created.',
                              style: Theme.of(context).textTheme.bodyMedium
                                  ?.copyWith(fontWeight: FontWeight.w600),
                            ),
                          ),
                          if (conflicts.isNotEmpty) ...[
                            const SizedBox(height: 8),
                            CampusCard(
                              borderColor: tokens.gold,
                              child: Text(
                                '${conflicts.length} date(s) already have a '
                                'session for this section '
                                '(${conflicts.take(3).join(', ')}). The backend '
                                'rejects the whole request until the range is '
                                'clear.',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ),
                          ],
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  CampusCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          _mode == SessionMode.inPerson
                              ? 'QR defaults (in person)'
                              : 'Checkpoint timing',
                          style: Theme.of(context).textTheme.titleSmall
                              ?.copyWith(fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 8),
                        if (_mode == SessionMode.inPerson) ...[
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: CampusTextField(
                                  key: const ValueKey<String>('qr-validity'),
                                  controller: _qrValidity,
                                  label: 'QR validity (1–15 min)',
                                  keyboardType: TextInputType.number,
                                  inputFormatters: wholeNumberFormatters(2),
                                  errorText: _qrIssue,
                                  onChanged: (_) => setState(() {}),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: CampusTextField(
                                  key: const ValueKey<String>('qr-grace'),
                                  controller: _grace,
                                  label: 'Grace (0–60 min)',
                                  keyboardType: TextInputType.number,
                                  inputFormatters: wholeNumberFormatters(2),
                                  errorText: _graceIssue,
                                  onChanged: (_) => setState(() {}),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(
                            'Scans inside the QR window are Present; scans in '
                            'the grace window are Late. The session auto-ends '
                            'when grace expires.',
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.muted),
                          ),
                        ] else
                          Text(
                            'Online sessions use two 60–300 second checkpoints '
                            'configured in the cockpit. No location is '
                            'collected (RA 10173).',
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.muted),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 12),
                  CampusCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          _mode == SessionMode.inPerson
                              ? 'Classroom geofence'
                              : 'Privacy',
                          style: Theme.of(context).textTheme.titleSmall
                              ?.copyWith(fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 8),
                        if (_mode == SessionMode.inPerson)
                          GeofenceMapPicker(
                            latitude: _latitude,
                            longitude: _longitude,
                            radiusMeters: _radius,
                            onChanged: (latitude, longitude) => setState(() {
                              _latitude = latitude;
                              _longitude = longitude;
                            }),
                            onRadiusChanged: (radius) =>
                                setState(() => _radius = radius),
                          )
                        else
                          Text(
                            'Online sessions collect no GPS. Students scan '
                            'both checkpoints from anywhere; the optional '
                            'meeting PIN blocks forwarded screenshots.',
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.muted),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 18),
                  FormProblems(
                    problems: [?_error, if (_attempted) ..._problems],
                  ),
                  CampusButton(
                    label: _bulkMode
                        ? 'Create $bulkCount session(s)'
                        : 'Create session',
                    icon: Icons.event_available_outlined,
                    loading: _submitting,
                    onPressed: _submitting ? null : _submit,
                  ),
                ],
              ),
            ),
    );
  }
}

class _DateField extends StatelessWidget {
  const _DateField({
    required this.label,
    required this.controller,
    required this.onChanged,
    required this.onPick,
  });

  final String label;
  final TextEditingController controller;
  final ValueChanged<String> onChanged;
  final VoidCallback onPick;

  @override
  Widget build(BuildContext context) {
    return CampusTextField(
      controller: controller,
      label: label,
      hint: 'YYYY-MM-DD',
      readOnly: true,
      onChanged: onChanged,
      suffix: IconButton(
        tooltip: 'Pick $label',
        onPressed: onPick,
        icon: const Icon(Icons.calendar_today_outlined, size: 18),
      ),
    );
  }
}

class _BulkRowEditor extends StatefulWidget {
  const _BulkRowEditor({required this.row, required this.onChanged});

  final _BulkEdit row;
  final VoidCallback onChanged;

  @override
  State<_BulkRowEditor> createState() => _BulkRowEditorState();
}

class _BulkRowEditorState extends State<_BulkRowEditor> {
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
              Checkbox(
                value: widget.row.selected,
                onChanged: (value) {
                  setState(() => widget.row.selected = value ?? true);
                  widget.onChanged();
                },
              ),
              Expanded(
                child: DropdownButton<String>(
                  value: widget.row.day,
                  isExpanded: true,
                  underline: const SizedBox.shrink(),
                  items: [
                    for (final day in _days)
                      DropdownMenuItem<String>(value: day, child: Text(day)),
                  ],
                  onChanged: (value) {
                    if (value == null) return;
                    setState(() => widget.row.day = value);
                    widget.onChanged();
                  },
                ),
              ),
            ],
          ),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: widget.row.start,
                  keyboardType: TextInputType.datetime,
                  inputFormatters: timeInputFormatters,
                  onChanged: (_) {
                    setState(() {});
                    widget.onChanged();
                  },
                  decoration: const InputDecoration(
                    labelText: 'Start',
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: widget.row.end,
                  keyboardType: TextInputType.datetime,
                  inputFormatters: timeInputFormatters,
                  onChanged: (_) {
                    setState(() {});
                    widget.onChanged();
                  },
                  decoration: const InputDecoration(
                    labelText: 'End',
                    isDense: true,
                  ),
                ),
              ),
            ],
          ),
          if (widget.row.selected &&
              sessionTimeIssue(
                    widget.row.start.text.trim(),
                    widget.row.end.text.trim(),
                  ) !=
                  null)
            _FieldError(
              sessionTimeIssue(
                widget.row.start.text.trim(),
                widget.row.end.text.trim(),
              )!,
            ),
        ],
      ),
    );
  }
}

/// A short reason under the fields it is about.
class _FieldError extends StatelessWidget {
  const _FieldError(this.message);

  final String message;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Text(
        message,
        style: Theme.of(context).textTheme.bodySmall?.copyWith(
          color: Theme.of(context).colorScheme.error,
        ),
      ),
    );
  }
}
