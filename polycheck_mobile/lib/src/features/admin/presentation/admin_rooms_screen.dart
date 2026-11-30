import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/api_providers.dart';
import '../../../core/models/room.dart';
import '../../../core/network/api_error.dart';
import '../../../core/providers/session_provider.dart';
import '../../../core/theme/brand_theme.dart';
import '../../../core/utils/list_search.dart';
import '../../../core/widgets/campus_bottom_sheet.dart';
import '../../../core/widgets/campus_button.dart';
import '../../../core/widgets/campus_card.dart';
import '../../../core/widgets/campus_empty_state.dart';
import '../../../core/widgets/campus_text_field.dart';
import '../../../core/widgets/campus_toast.dart';
import '../../../core/widgets/form_feedback.dart';
import '../domain/admin_access.dart';
import 'widgets/admin_common.dart';

/// Institution room catalog — W6 admin console surface.
///
/// Super admins create, edit, deactivate and delete rooms; teachers pick them
/// when creating sections and sessions. Deactivated rooms vanish from the
/// pickers while history keeps the link, so removal is a soft toggle first and
/// a hard delete only when nothing references the room (409 → deactivate).
class AdminRoomsScreen extends ConsumerStatefulWidget {
  const AdminRoomsScreen({super.key});

  @override
  ConsumerState<AdminRoomsScreen> createState() => _AdminRoomsScreenState();
}

class _AdminRoomsScreenState extends ConsumerState<AdminRoomsScreen> {
  final TextEditingController _search = TextEditingController();
  List<PolyRoom> _rooms = const <PolyRoom>[];
  bool _loading = true;
  String? _error;
  String? _busyId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _load();
    });
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = _rooms.isEmpty;
      _error = null;
    });
    try {
      final rooms = await ref
          .read(roomsApiProvider)
          .getRooms(includeInactive: true);
      if (!mounted) return;
      setState(() {
        _rooms = rooms;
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
        _error = 'Unable to load the room catalog: $error';
      });
    }
  }

  List<PolyRoom> get _listed => _rooms
      .where(
        (room) =>
            matchesQuery(_search.text, [room.code, room.name, room.building]),
      )
      .toList(growable: false);

  Future<void> _openCreate() async {
    await showCampusBottomSheet<bool>(
      context,
      title: 'New room',
      child: const _RoomEditSheet(),
    );
    if (mounted) _load();
  }

  Future<void> _openEdit(PolyRoom room) async {
    final saved = await showCampusBottomSheet<bool>(
      context,
      title: 'Edit ${room.code}',
      child: _RoomEditSheet(room: room),
    );
    if (saved == true && mounted) _load();
  }

  Future<void> _toggleActive(PolyRoom room) async {
    if (_busyId != null) return;
    final activating = !room.isActive;
    setState(() => _busyId = room.id);
    try {
      await ref
          .read(roomsApiProvider)
          .updateRoom(room.id, UpdateRoomInput(isActive: activating));
      if (!mounted) return;
      CampusToast.showIn(
        context,
        activating
            ? '${room.code} is active again.'
            : '${room.code} deactivated — it disappears from the pickers.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to update ${room.code}: $error',
        tone: CampusToastTone.error,
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _delete(PolyRoom room) async {
    if (_busyId != null) return;
    final confirmed = await showAdminConfirm(
      context,
      title: 'Delete ${room.code}?',
      message:
          'This removes the room from the catalog for good. It only works '
          'while no section, schedule row or class meeting references it — '
          'otherwise deactivate it instead.',
      confirmLabel: 'Delete',
      destructive: true,
    );
    if (!confirmed || !mounted) return;
    setState(() => _busyId = room.id);
    try {
      await ref.read(roomsApiProvider).deleteRoom(room.id);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${room.code} deleted.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        error.status == 409
            ? '${room.code} is still used by a section or class — deactivate '
                  'it instead.'
            : error.message,
        tone: CampusToastTone.error,
      );
    } catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to delete ${room.code}: $error',
        tone: CampusToastTone.error,
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    ref.watch(sessionProvider).user;
    final listed = _listed;
    final activeCount = _rooms.where((room) => room.isActive).length;

    return AdminScaffold(
      title: 'Rooms',
      subtitle: '$activeCount active · ${_rooms.length} total',
      section: AdminSection.rooms,
      actions: [
        IconButton(
          tooltip: 'Refresh rooms',
          onPressed: _loading ? null : _load,
          icon: const Icon(Icons.refresh),
        ),
        IconButton(
          key: const ValueKey('admin-room-create'),
          tooltip: 'New room',
          onPressed: _openCreate,
          icon: const Icon(Icons.add),
        ),
      ],
      body: _loading
          ? const AdminLoading(label: 'Loading rooms…')
          : _error != null && _rooms.isEmpty
          ? AdminErrorState(message: _error!, onRetry: _load)
          : RefreshIndicator(
              color: BrandTheme.of(context).maroon,
              onRefresh: _load,
              child: ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                padding: const EdgeInsets.all(16),
                children: [
                  CampusTextField(
                    key: const ValueKey('admin-room-search'),
                    controller: _search,
                    label: 'Search',
                    hint: 'Room code, name, or building',
                    prefixIcon: Icons.search,
                    onChanged: (_) => setState(() {}),
                  ),
                  const SizedBox(height: 12),
                  if (listed.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 32),
                      child: CampusEmptyState(
                        icon: Icons.meeting_room_outlined,
                        title: 'No room matches',
                        message:
                            'Create the first catalog room with the + button.',
                      ),
                    )
                  else
                    for (final room in listed)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: _RoomRow(
                          room: room,
                          busy: _busyId == room.id,
                          onEdit: () => _openEdit(room),
                          onToggle: () => _toggleActive(room),
                          onDelete: () => _delete(room),
                        ),
                      ),
                ],
              ),
            ),
    );
  }
}

class _RoomRow extends StatelessWidget {
  const _RoomRow({
    required this.room,
    required this.busy,
    required this.onEdit,
    required this.onToggle,
    required this.onDelete,
  });

  final PolyRoom room;
  final bool busy;
  final VoidCallback onEdit;
  final VoidCallback onToggle;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final details = <String>[
      if (room.building?.trim().isNotEmpty ?? false) room.building!.trim(),
      if (room.capacity != null) 'Capacity ${room.capacity}',
      '${room.sectionCount} section(s)',
    ];

    return CampusCard(
      semanticLabel:
          '${room.code} room, ${room.isActive ? 'active' : 'inactive'}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            room.name?.trim().isNotEmpty ?? false
                                ? '${room.code} — ${room.name}'
                                : room.code,
                            style: text.titleSmall?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        AdminStatusChip(
                          label: room.isActive ? 'Active' : 'Inactive',
                          active: true,
                          positive: room.isActive,
                        ),
                      ],
                    ),
                    if (details.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        details.join(' · '),
                        style: text.bodySmall?.copyWith(color: tokens.muted),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              TextButton.icon(
                key: ValueKey('admin-room-edit-${room.id}'),
                onPressed: busy ? null : onEdit,
                icon: const Icon(Icons.edit_outlined, size: 16),
                label: const Text('Edit'),
              ),
              const SizedBox(width: 4),
              TextButton.icon(
                key: ValueKey('admin-room-toggle-${room.id}'),
                onPressed: busy ? null : onToggle,
                icon: Icon(
                  room.isActive
                      ? Icons.visibility_off_outlined
                      : Icons.visibility_outlined,
                  size: 16,
                ),
                label: Text(room.isActive ? 'Deactivate' : 'Activate'),
              ),
              const SizedBox(width: 4),
              TextButton.icon(
                key: ValueKey('admin-room-delete-${room.id}'),
                onPressed: busy ? null : onDelete,
                style: TextButton.styleFrom(
                  foregroundColor: Theme.of(context).colorScheme.error,
                ),
                icon: const Icon(Icons.delete_outline, size: 16),
                label: const Text('Delete'),
              ),
              if (busy) ...[
                const SizedBox(width: 8),
                const SizedBox(
                  width: 14,
                  height: 14,
                  child: CircularProgressIndicator(strokeWidth: 2),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }
}

/// Create/edit sheet: code (required, ≤40), name, building, capacity.
class _RoomEditSheet extends ConsumerStatefulWidget {
  const _RoomEditSheet({this.room});

  final PolyRoom? room;

  @override
  ConsumerState<_RoomEditSheet> createState() => _RoomEditSheetState();
}

class _RoomEditSheetState extends ConsumerState<_RoomEditSheet> {
  late final TextEditingController _code = TextEditingController(
    text: widget.room?.code ?? '',
  );
  late final TextEditingController _name = TextEditingController(
    text: widget.room?.name ?? '',
  );
  late final TextEditingController _building = TextEditingController(
    text: widget.room?.building ?? '',
  );
  late final TextEditingController _capacity = TextEditingController(
    text: widget.room?.capacity?.toString() ?? '',
  );
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    _code.dispose();
    _name.dispose();
    _building.dispose();
    _capacity.dispose();
    super.dispose();
  }

  bool get _changed {
    final room = widget.room;
    if (room == null) {
      return _code.text.trim().isNotEmpty ||
          _name.text.trim().isNotEmpty ||
          _building.text.trim().isNotEmpty ||
          _capacity.text.trim().isNotEmpty;
    }
    return _code.text.trim() != room.code ||
        _name.text.trim() != (room.name ?? '') ||
        _building.text.trim() != (room.building ?? '') ||
        _capacity.text.trim() != (room.capacity?.toString() ?? '');
  }

  int? get _parsedCapacity {
    final text = _capacity.text.trim();
    if (text.isEmpty) return null;
    return int.tryParse(text);
  }

  Future<void> _save() async {
    if (_saving || !_changed) return;
    final code = _code.text.trim();
    if (code.isEmpty) {
      setState(() => _error = 'Enter the room code.');
      return;
    }
    if (code.length > 40) {
      setState(() => _error = 'Room codes are limited to 40 characters.');
      return;
    }
    final capacity = _parsedCapacity;
    if (_capacity.text.trim().isNotEmpty && capacity == null) {
      setState(() => _error = 'Capacity must be a whole number.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final api = ref.read(roomsApiProvider);
      final room = widget.room;
      if (room == null) {
        await api.createRoom(
          CreateRoomInput(
            code: code,
            name: _name.text.trim().isEmpty ? null : _name.text.trim(),
            building: _building.text.trim().isEmpty
                ? null
                : _building.text.trim(),
            capacity: capacity,
          ),
        );
      } else {
        // Erased fields are sent too, or an old value could never be removed.
        await api.updateRoom(
          room.id,
          UpdateRoomInput(
            code: code,
            name: _name.text.trim(),
            building: _building.text.trim(),
            capacity: capacity,
          ),
          clearCapacity: capacity == null && room.capacity != null,
        );
      }
      if (!mounted) return;
      CampusToast.showIn(
        context,
        room == null ? '$code created.' : '$code updated.',
        tone: CampusToastTone.success,
      );
      Navigator.of(context).pop(true);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = 'The room could not be saved: $error';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        CampusTextField(
          key: const ValueKey('admin-room-code'),
          controller: _code,
          label: 'Room code',
          hint: 'e.g. CCIS Lab 3',
          helperText: 'Up to 40 characters. Teachers see this in the pickers.',
          textCapitalization: TextCapitalization.characters,
          maxLength: 40,
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 12),
        CampusTextField(
          key: const ValueKey('admin-room-name'),
          controller: _name,
          label: 'Name (optional)',
          hint: 'e.g. Computer Laboratory 3',
          textCapitalization: TextCapitalization.words,
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 12),
        CampusTextField(
          controller: _building,
          label: 'Building (optional)',
          hint: 'e.g. Main Building',
          textCapitalization: TextCapitalization.words,
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 12),
        CampusTextField(
          key: const ValueKey('admin-room-capacity'),
          controller: _capacity,
          label: 'Capacity (optional)',
          keyboardType: TextInputType.number,
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 14),
        FormProblems(problems: [?_error]),
        CampusButton(
          key: const ValueKey('admin-room-save'),
          label: widget.room == null ? 'Create room' : 'Save changes',
          icon: Icons.save_outlined,
          loading: _saving,
          onPressed: _saving || !_changed ? null : _save,
        ),
        const SizedBox(height: 8),
        CampusButton(
          label: 'Cancel',
          variant: CampusButtonVariant.outline,
          onPressed: _saving ? null : () => Navigator.of(context).pop(false),
        ),
      ],
    );
  }
}
