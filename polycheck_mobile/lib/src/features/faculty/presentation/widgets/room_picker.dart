import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';

/// What a room field currently holds (mirrors web `RoomSelect` `RoomValue`).
///
/// [roomId] is the catalog link the server writes occupancy from; [room] is
/// the display snapshot / free text. A value with only [room] set is free text
/// that may still resolve to a catalog room by case-insensitive code match.
class RoomValue {
  const RoomValue({this.roomId, this.room = ''});

  final String? roomId;
  final String room;

  bool get isEmpty => roomId == null && room.trim().isEmpty;

  bool get isCatalogPick => roomId != null;

  @override
  bool operator ==(Object other) =>
      other is RoomValue && other.roomId == roomId && other.room == room;

  @override
  int get hashCode => Object.hash(roomId, room);
}

/// Sentinel sheet value for the "Other — specify manually" escape hatch.
const String customRoomOption = '__custom__';

/// Free text that matches an active catalog room code resolves the same way
/// server-side, so it gets the same availability check and chip.
PolyRoom? resolveCatalogRoomText(List<PolyRoom> rooms, String? text) {
  final trimmed = text?.trim().toLowerCase();
  if (trimmed == null || trimmed.isEmpty) return null;
  for (final room in rooms) {
    if (room.code.toLowerCase() == trimmed) return room;
  }
  return null;
}

/// One occupant line: `subject · section · teacher · HH:mm–HH:mm`.
String roomOccupantLine(RoomOccupant occupant) {
  final parts = <String>[
    if (occupant.subjectName.trim().isNotEmpty) occupant.subjectName.trim(),
    if (occupant.sectionLabel.trim().isNotEmpty) occupant.sectionLabel.trim(),
    if (occupant.teacherName.trim().isNotEmpty) occupant.teacherName.trim(),
    '${occupant.startTime}–${occupant.endTime}',
  ];
  return parts.join(' · ');
}

/// What the picker currently knows about the chosen room's occupancy.
enum RoomAvailabilityStateKind { idle, loading, unknown, ready }

class RoomAvailabilityInfo {
  const RoomAvailabilityInfo.idle()
    : kind = RoomAvailabilityStateKind.idle,
      room = null,
      result = null;
  const RoomAvailabilityInfo.loading(this.room)
    : kind = RoomAvailabilityStateKind.loading,
      result = null;
  const RoomAvailabilityInfo.unknown(this.room)
    : kind = RoomAvailabilityStateKind.unknown,
      result = null;
  const RoomAvailabilityInfo.ready(this.room, this.result)
    : kind = RoomAvailabilityStateKind.ready;

  /// The catalog room the current value resolves to; null for unmatched free
  /// text. Reported even before a fetch runs (no window yet) so callers can
  /// resolve free text against the catalog without re-fetching.
  final PolyRoom? room;
  final RoomAvailabilityStateKind kind;
  final RoomAvailabilityResult? result;

  bool get isOccupied =>
      kind == RoomAvailabilityStateKind.ready &&
      result?.status == RoomAvailabilityStatus.occupied;

  /// Another professor reserved part of this time.
  bool get isBlocked =>
      kind == RoomAvailabilityStateKind.ready && (result?.blocked ?? false);

  @override
  bool operator ==(Object other) =>
      other is RoomAvailabilityInfo &&
      other.kind == kind &&
      other.room?.id == room?.id &&
      identical(other.result, result);

  @override
  int get hashCode => Object.hash(kind, room?.id, identityHashCode(result));
}

/// Catalog room picker (W6, plan §4.5) — the Flutter counterpart of the web
/// `RoomSelect`.
///
/// A sheet picker fed by `GET /rooms` plus an "Other — specify manually"
/// free-text fallback (mirroring the course picker). When a full candidate
/// window is supplied it fetches live availability for the resolved room and
/// renders the D-C status chip: **AVAILABLE**, **RESERVED** (maroon fill) or
/// **ALSO USED** by an unreserved class, with up to two occupant lines and a
/// `+N more` tail. A failure degrades to "status unknown" and never blocks the form —
/// the server re-checks occupancy authoritatively on save.
class RoomPickerField extends ConsumerStatefulWidget {
  const RoomPickerField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.date,
    this.startTime,
    this.endTime,
    this.excludeSectionId,
    this.allowCustom = true,
    this.enabled = true,
    this.hint,
    this.maxLength = 100,
    this.onAvailabilityChange,
  });

  final String label;
  final RoomValue value;
  final ValueChanged<RoomValue> onChanged;

  /// When all three are present the picker fetches availability.
  final String? date;
  final String? startTime;
  final String? endTime;

  /// The room of the section being created never conflicts with itself.
  final String? excludeSectionId;

  /// Hides "Other — specify manually". Default true.
  final bool allowCustom;
  final bool enabled;
  final String? hint;
  final int maxLength;

  /// Reports the resolved room + live occupancy so callers can stop a booking
  /// over a reservation and offer to reserve a listed room. Fired whenever the resolved room or availability
  /// changes, including the initial resolve before any fetch.
  final ValueChanged<RoomAvailabilityInfo>? onAvailabilityChange;

  @override
  ConsumerState<RoomPickerField> createState() => _RoomPickerFieldState();
}

class _RoomPickerFieldState extends ConsumerState<RoomPickerField> {
  List<PolyRoom>? _rooms;
  String? _roomsError;
  final TextEditingController _custom = TextEditingController();
  bool _customOpen = false;
  Timer? _availabilityDebounce;
  int _availabilityRequestId = 0;
  RoomAvailabilityInfo _availability = const RoomAvailabilityInfo.idle();
  RoomAvailabilityInfo? _lastReported;

  @override
  void initState() {
    super.initState();
    // Prefilled free text (e.g. the section's room) starts manual so the
    // teacher sees what is set.
    _customOpen = widget.value.roomId == null && widget.value.room.isNotEmpty;
    _custom.text = widget.value.room;
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadRooms());
  }

  @override
  void didUpdateWidget(RoomPickerField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.value != widget.value ||
        oldWidget.date != widget.date ||
        oldWidget.startTime != widget.startTime ||
        oldWidget.endTime != widget.endTime ||
        oldWidget.excludeSectionId != widget.excludeSectionId) {
      _scheduleAvailabilityCheck();
    }
  }

  @override
  void dispose() {
    _availabilityDebounce?.cancel();
    _custom.dispose();
    super.dispose();
  }

  Future<void> _loadRooms() async {
    try {
      final rooms = await ref.read(roomsApiProvider).getRooms();
      if (!mounted) return;
      setState(() {
        _rooms = rooms;
        _roomsError = null;
      });
      // Rooms arriving can resolve a previously unmatched free-text value.
      _scheduleAvailabilityCheck();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() {
        _rooms = const <PolyRoom>[];
        _roomsError = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _rooms = const <PolyRoom>[];
        _roomsError = 'The room catalog could not be loaded: $error';
      });
    }
  }

  PolyRoom? get _selectedRoom {
    final rooms = _rooms;
    final roomId = widget.value.roomId;
    if (rooms == null || roomId == null) return null;
    for (final room in rooms) {
      if (room.id == roomId) return room;
    }
    return null;
  }

  PolyRoom? get _customMatch => widget.value.roomId == null
      ? resolveCatalogRoomText(_rooms ?? const <PolyRoom>[], widget.value.room)
      : null;

  PolyRoom? get _resolvedRoom => _selectedRoom ?? _customMatch;

  bool get _manualMode =>
      _customOpen || _roomsError != null || _customMatch != null;

  void _emit(RoomValue value) => widget.onChanged(value);

  Future<void> _pickRoom() async {
    final rooms = _rooms;
    if (rooms == null) return;
    final selection = await showCampusBottomSheet<String>(
      context,
      title: 'Pick a room',
      maxHeight: MediaQuery.sizeOf(context).height * 0.65,
      child: _RoomPickerSheet(
        rooms: rooms,
        selectedRoomId: widget.value.roomId,
        allowCustom: widget.allowCustom,
      ),
    );
    if (selection == null || !mounted) return;
    if (selection == customRoomOption) {
      setState(() {
        _customOpen = true;
        _custom.text = widget.value.room;
      });
      _emit(RoomValue(room: widget.value.room));
      return;
    }
    if (selection.isEmpty) {
      setState(() => _customOpen = false);
      _emit(const RoomValue());
      return;
    }
    for (final room in rooms) {
      if (room.id == selection) {
        setState(() => _customOpen = false);
        _emit(RoomValue(roomId: room.id, room: room.code));
        return;
      }
    }
  }

  void _setAvailability(RoomAvailabilityInfo info) {
    if (_availability == info) return;
    setState(() => _availability = info);
    _reportAvailability(info);
  }

  /// Reports the resolved room + occupancy to the caller. Deferred to a
  /// post-frame callback because the report can originate inside
  /// `didUpdateWidget` (build phase), where a synchronous parent `setState`
  /// would throw "setState() called during build".
  void _reportAvailability(RoomAvailabilityInfo info) {
    if (_lastReported == info) return;
    _lastReported = info;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      widget.onAvailabilityChange?.call(info);
    });
  }

  /// Sequence guard: every window/value change invalidates the previous
  /// request, so a stale response can never leave a phantom status behind.
  void _scheduleAvailabilityCheck() {
    _availabilityDebounce?.cancel();
    final room = _resolvedRoom;
    final date = widget.date;
    final start = widget.startTime?.trim() ?? '';
    final end = widget.endTime?.trim() ?? '';
    final windowValid =
        date != null &&
        RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(date) &&
        isValidCampusTime(start) &&
        isValidCampusTime(end) &&
        end.compareTo(start) > 0;
    if (room == null || !windowValid) {
      _availabilityRequestId += 1;
      _setAvailability(const RoomAvailabilityInfo.idle());
      return;
    }
    _availabilityDebounce = Timer(const Duration(milliseconds: 250), () {
      if (!mounted) return;
      _fetchAvailability(room, date, start, end);
    });
  }

  Future<void> _fetchAvailability(
    PolyRoom room,
    String date,
    String start,
    String end,
  ) async {
    final requestId = ++_availabilityRequestId;
    _setAvailability(RoomAvailabilityInfo.loading(room));
    try {
      final results = await ref
          .read(roomsApiProvider)
          .getRoomAvailability(
            date: date,
            startTime: start,
            endTime: end,
            roomId: room.id,
            excludeSectionId: widget.excludeSectionId,
          );
      if (!mounted || requestId != _availabilityRequestId) return;
      RoomAvailabilityResult? result;
      for (final candidate in results) {
        if (candidate.roomId == room.id) result = candidate;
      }
      _setAvailability(RoomAvailabilityInfo.ready(room, result));
    } catch (_) {
      // Availability is advisory only: the server re-checks on save.
      if (!mounted || requestId != _availabilityRequestId) return;
      _setAvailability(RoomAvailabilityInfo.unknown(room));
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final rooms = _rooms;
    final resolved = _resolvedRoom;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          widget.label.toUpperCase(),
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            color: tokens.muted,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.5,
          ),
        ),
        const SizedBox(height: 4),
        if (_manualMode) ...[
          CampusTextField(
            key: const ValueKey('room-picker-custom'),
            controller: _custom,
            hint: 'e.g. CCIS Lab 3',
            enabled: widget.enabled && widget.value.roomId == null,
            readOnly: widget.value.roomId != null,
            maxLength: widget.maxLength,
            onChanged: (value) => _emit(RoomValue(room: value)),
          ),
          if (widget.allowCustom && rooms != null && widget.enabled)
            TextButton(
              key: const ValueKey('room-picker-back-to-catalog'),
              onPressed: () {
                setState(() => _customOpen = false);
                _emit(const RoomValue());
              },
              style: TextButton.styleFrom(
                padding: const EdgeInsets.symmetric(horizontal: 4),
                minimumSize: const Size(0, 36),
              ),
              child: Text(
                'Pick from the room catalog instead',
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: tokens.isDark ? tokens.gold : tokens.maroon,
                ),
              ),
            ),
        ] else
          InkWell(
            key: const ValueKey('room-picker-open'),
            onTap: widget.enabled ? _pickRoom : null,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
              decoration: BoxDecoration(
                border: Border.all(color: tokens.borderSubtle),
                color: tokens.surface,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      resolved == null
                          ? 'Select a room…'
                          : (resolved.name?.trim().isNotEmpty ?? false)
                          ? '${resolved.code} — ${resolved.name}'
                          : resolved.code,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: resolved == null
                            ? tokens.muted
                            : tokens.onSurface,
                      ),
                    ),
                  ),
                  Icon(Icons.expand_more, size: 20, color: tokens.muted),
                ],
              ),
            ),
          ),
        if (_roomsError != null) ...[
          const SizedBox(height: 6),
          Text(
            '$_roomsError Try again — or type a room name instead.',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted),
          ),
          TextButton(
            key: const ValueKey('room-picker-retry'),
            onPressed: _loadRooms,
            style: TextButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 4),
              minimumSize: const Size(0, 36),
            ),
            child: const Text('Try again'),
          ),
        ],
        if (widget.hint != null && !_manualMode) ...[
          const SizedBox(height: 4),
          Text(
            widget.hint!,
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted),
          ),
        ],
        if (_manualMode &&
            rooms != null &&
            _customMatch == null &&
            widget.value.roomId == null &&
            widget.value.room.trim().isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Text(
              'Not in the room catalog — no availability check (the server '
              'still verifies on save).',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.muted),
            ),
          ),
        RoomAvailabilityChip(state: _availability, date: widget.date),
      ],
    );
  }
}

class _RoomPickerSheet extends StatelessWidget {
  const _RoomPickerSheet({
    required this.rooms,
    required this.selectedRoomId,
    required this.allowCustom,
  });

  final List<PolyRoom> rooms;
  final String? selectedRoomId;
  final bool allowCustom;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (rooms.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 18),
            child: Text(
              'The room catalog is empty. Specify the room manually below.',
              textAlign: TextAlign.center,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.muted),
            ),
          )
        else
          for (final room in rooms)
            ListTile(
              key: ValueKey('room-option-${room.id}'),
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(
                (room.name?.trim().isNotEmpty ?? false)
                    ? '${room.code} — ${room.name}'
                    : room.code,
              ),
              subtitle: room.capacity != null
                  ? Text(
                      'Capacity ${room.capacity}',
                      style: Theme.of(
                        context,
                      ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                    )
                  : null,
              trailing: selectedRoomId == room.id
                  ? const Icon(Icons.check)
                  : null,
              onTap: () => Navigator.of(context).pop(room.id),
            ),
        if (allowCustom) ...[
          const Divider(height: 20),
          ListTile(
            key: const ValueKey('room-option-custom'),
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.edit_outlined, size: 18),
            title: const Text('Other — specify manually'),
            trailing: selectedRoomId == null
                ? Icon(Icons.check, color: tokens.muted)
                : null,
            onTap: () => Navigator.of(context).pop(customRoomOption),
          ),
        ],
      ],
    );
  }
}

/// The D-C status chip. Rendered standalone so screens can also show it for a
/// room resolved outside [RoomPickerField].
class RoomAvailabilityChip extends StatelessWidget {
  const RoomAvailabilityChip({
    super.key,
    required this.state,
    this.date,
    this.maxOccupants = 2,
  });

  final RoomAvailabilityInfo state;
  final String? date;
  final int maxOccupants;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    switch (state.kind) {
      case RoomAvailabilityStateKind.idle:
        return const SizedBox.shrink();
      case RoomAvailabilityStateKind.loading:
        return Padding(
          padding: const EdgeInsets.only(top: 6),
          child: Row(
            children: [
              const SizedBox(
                width: 12,
                height: 12,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
              const SizedBox(width: 8),
              Text(
                'Checking room availability…',
                style: Theme.of(
                  context,
                ).textTheme.bodySmall?.copyWith(color: tokens.muted),
              ),
            ],
          ),
        );
      case RoomAvailabilityStateKind.unknown:
        return Container(
          key: const ValueKey('room-availability-unknown'),
          margin: const EdgeInsets.only(top: 6),
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            border: Border.all(color: tokens.borderSubtle),
          ),
          child: Text(
            'Availability unknown — the server will still check before saving.',
            style: Theme.of(
              context,
            ).textTheme.bodySmall?.copyWith(color: tokens.muted),
          ),
        );
      case RoomAvailabilityStateKind.ready:
        final result = state.result;
        if (result == null) return const SizedBox.shrink();
        if (result.status != RoomAvailabilityStatus.occupied) {
          return Container(
            key: const ValueKey('room-availability-available'),
            margin: const EdgeInsets.only(top: 6),
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(border: Border.all(color: tokens.gold)),
            child: Text(
              'AVAILABLE',
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.isDark ? tokens.gold : tokens.maroon,
                fontWeight: FontWeight.w800,
                letterSpacing: 0.8,
              ),
            ),
          );
        }
        final blocked = result.blocked;
        final occupants = [
          for (final occupant in result.occupants)
            if (!blocked || occupant.blocking) occupant,
        ];
        final textColor = blocked ? Colors.white : tokens.onSurface;
        // Strongest evidence first: a live class outranks a future booking,
        // then chronological (web parity).
        occupants.sort((left, right) {
          if (left.live != right.live) return left.live ? -1 : 1;
          return left.startTime.compareTo(right.startTime);
        });
        final shown = occupants.take(maxOccupants).toList(growable: false);
        final moreCount = occupants.length - shown.length;
        final lineStyle = Theme.of(
          context,
        ).textTheme.bodySmall?.copyWith(color: textColor, height: 1.35);
        return Container(
          key: const ValueKey('room-availability-occupied'),
          margin: const EdgeInsets.only(top: 6),
          padding: const EdgeInsets.all(8),
          decoration: BoxDecoration(
            color: blocked ? tokens.maroon : null,
            border: Border.all(color: blocked ? tokens.maroon : tokens.gold),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                blocked
                    ? 'RESERVED AT THIS TIME'
                    : 'ALSO USED BY ANOTHER CLASS, NOT RESERVED',
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: textColor,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 0.8,
                ),
              ),
              const SizedBox(height: 4),
              for (final occupant in shown)
                Text(
                  '${roomOccupantLine(occupant)}'
                  '${occupant.live && date == formatCampusDate() ? ' · LIVE NOW' : ''}',
                  style: lineStyle,
                ),
              if (moreCount > 0)
                Text(
                  '+$moreCount more booking${moreCount == 1 ? '' : 's'}',
                  style: lineStyle,
                ),
              const SizedBox(height: 4),
              Text(
                blocked
                    ? 'Pick another room or time.'
                    : 'You can still book it.',
                style: lineStyle,
              ),
            ],
          ),
        );
    }
  }
}
