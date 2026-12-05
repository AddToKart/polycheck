import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:go_router/go_router.dart';
import 'package:uuid/uuid.dart';

import '../../../core/database/session_cache.dart';
import '../../../core/polycheck_core.dart';
import '../../../core/sync/faculty_qr_activation_queue.dart';
import '../data/cockpit_realtime.dart';
import '../data/faculty_logic.dart';
import '../data/session_wizard.dart';
import '../data/teacher_signing_key.dart';
import 'widgets/class_monitoring_form.dart';
import 'widgets/session_room_card.dart';
import 'widgets/cockpit_dialogs.dart';
import 'widgets/qr_share.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/status_change_dialog.dart';
import '../../../core/utils/attendance_edit.dart';
import 'widgets/qr_token_panel.dart';
import 'widgets/cockpit_proofs_section.dart';
import 'widgets/meeting_attendance_section.dart';

/// Live session cockpit (web parity): locally signed Ed25519 tokens, dual
/// online checkpoints with meeting PINs, realtime roster, manual overrides,
/// polling fallback, and End Session resolution.
class SessionCockpitScreen extends ConsumerStatefulWidget {
  const SessionCockpitScreen({super.key, required this.sessionId});

  final String sessionId;

  @override
  ConsumerState<SessionCockpitScreen> createState() =>
      _SessionCockpitScreenState();
}

class _SessionCockpitScreenState extends ConsumerState<SessionCockpitScreen> {
  bool _loading = true;
  String? _error;
  Session? _session;
  Section? _section;
  List<User> _students = const <User>[];
  List<AttendanceRecord> _records = const <AttendanceRecord>[];

  bool _refreshing = false;
  bool _refreshQueued = false;
  DateTime? _lastUpdated;
  String? _busyAction;
  bool _pendingActivation = false;

  /// False once we know the school switched typed and uploaded codes off. Read in the background, never awaited, so
  /// starting a class (also offline) is never held up by the network.
  bool _codeEntryAvailable = true;

  /// The school's QR timing (student handbook values).
  SchoolQrTiming _schoolTiming = const SchoolQrTiming();

  /// The super admin's window for hand corrections after a class.
  int _editWindowHours = defaultAttendanceEditWindowHours;
  String? _activationSyncError;

  CheckpointType _checkpointTab = CheckpointType.start;
  String? _startPinPlain;
  String? _endPinPlain;
  CockpitStatusFilter _filter = CockpitStatusFilter.all;
  int _deniedCount = 0;
  SessionFinaleSummary? _finale;
  bool _realtimeConnected = false;

  Timer? _pollTimer;
  Timer? _ticker;
  CockpitRealtime? _realtime;

  TrustedClock get _clock => ref.read(trustedClockProvider);
  DateTime Function() get _deviceNow => ref.read(deviceNowProvider);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      unawaited(_loadSchoolSwitches());
      await _refresh(initial: true);
      // FLR-08: `_refresh` and `_connectRealtime` both await; the widget may
      // have been popped while they were in flight, in which case any further
      // `ref` read/`invalidate` throws after dispose.
      if (!mounted) return;
      await _connectRealtime();
      if (!mounted) return;
      // B-17: seed the denied-attempts log with the server-side record so
      // the radar list is populated even before the first anomaly event.
      _loadDeniedAttempts();
    });
  }

  @override
  void dispose() {
    _pollTimer?.cancel();
    _ticker?.cancel();
    _ticker = null;
    _realtime?.dispose();
    super.dispose();
  }

  /// 1 Hz repaint for the "Updated Ns ago" freshness label — the only
  /// time-relative text this screen renders (the token countdowns tick inside
  /// `TokenCountdown`).
  ///
  /// DD-F7: the timer used to be created without a handle, so `dispose()` could
  /// not cancel it and every cockpit visit leaked a periodic full rebuild for
  /// the rest of the process. It is now stored, cancelled on dispose, and only
  /// runs while that label is actually on screen (a successful refresh has
  /// recorded [_lastUpdated]).
  void _syncTicker() {
    if (!mounted || _lastUpdated == null) {
      _ticker?.cancel();
      _ticker = null;
      return;
    }
    _ticker ??= Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() {});
    });
  }

  Future<void> _connectRealtime() async {
    if (!mounted || _realtime != null) return;
    final realtime = CockpitRealtime(
      sessionId: widget.sessionId,
      // Re-read on every (re)connect so a rotated bearer is never stale
      // (DD-F18).
      readToken: () => ref.read(tokenStoreProvider).read(),
      onUpdate: () => _refresh(),
      onAnomaly: (event) {
        if (!mounted) return;
        setState(() => _deniedCount += 1);
        CampusToast.showIn(
          context,
          '${event.studentName ?? 'A student'} was outside the geofence'
          '${event.distanceMeters == null ? '' : ' (${event.distanceMeters!.round()} m)'}',
          tone: CampusToastTone.warning,
        );
        // B-17: refresh the denied-attempts log when the live anomaly event
        // arrives (the server already persisted the attempt).
        _loadDeniedAttempts();
      },
      onFinale: (summary) {
        if (!mounted) return;
        setState(() => _finale = summary);
        _refresh();
      },
      onConnectionChanged: (connected) {
        if (!mounted) return;
        setState(() => _realtimeConnected = connected);
      },
    );
    _realtime = realtime;
    await realtime.connect();
  }

  /// B-17: nudge the denied-attempts log provider (the section widget watches
  /// the family; the socket callback and the cockpit mount invalidate it).
  void _loadDeniedAttempts() {
    if (!mounted) return;
    ref.invalidate(cockpitDeniedAttemptsProvider(widget.sessionId));
  }

  Future<void> _refresh({bool initial = false}) async {
    // FLR-08: the realtime callback and the boot chain can both fire while the
    // screen is being torn down; every `ref` read below would throw.
    if (!mounted) return;
    if (_refreshing) {
      _refreshQueued = true;
      return;
    }
    _refreshing = true;
    if (initial && mounted) {
      setState(() {
        _loading = _session == null;
        _error = null;
      });
    }
    final owner = ref.read(sessionProvider).user;
    final database = ref.read(appDatabaseProvider);
    final activations = ref.read(facultyQrActivationQueueProvider);
    try {
      final sessionsApi = ref.read(sessionsApiProvider);
      final sectionsApi = ref.read(sectionsApiProvider);
      final attendanceApi = ref.read(attendanceApiProvider);
      final session = await sessionsApi.getSession(widget.sessionId);
      if (!mounted) return;
      PendingFacultyActivationRow? queued;
      if (owner != null &&
          owner.role == UserRole.teacher &&
          owner.id == session.teacherId) {
        if (!session.isActive && session.endedAt == null) {
          try {
            queued = await activations.read(owner.id, session.id);
          } on Object catch (error) {
            debugPrint('Unable to read saved professor activation: $error');
          }
        }
        // A cache failure must not delay a server-confirmed QR or the roster.
        unawaited(
          database
              .upsertSessions(owner.id, [session])
              .catchError(
                (Object error) =>
                    debugPrint('Unable to cache professor session: $error'),
              ),
        );
      }
      final results = await Future.wait<Object?>(<Future<Object?>>[
        sectionsApi.getSection(session.sectionId),
        sectionsApi.getSectionStudents(session.sectionId),
        attendanceApi.getAttendanceRecords(sessionId: session.id),
      ]);
      if (!mounted) return;
      final loadedSection = results[0] as Section?;
      if (loadedSection?.subjectArchivedAt != null) {
        context.pushReplacement(
          '/faculty/subjects/${loadedSection!.subjectId}',
        );
        return;
      }
      final roster = results[1] as List<SectionStudent>? ?? const [];
      final displayed = activations.localSession(session, queued);
      setState(() {
        _session = displayed;
        _pendingActivation = !session.isActive && displayed.isActive;
        _activationSyncError = session.isActive ? null : queued?.lastError;
        _section = results[0] as Section?;
        _students = roster.map((row) => row.student).toList(growable: false);
        _records =
            results[2] as List<AttendanceRecord>? ?? const <AttendanceRecord>[];
        _lastUpdated = _clock.now(deviceNow: _deviceNow);
        _loading = false;
        _error = null;
      });
      _ensurePolling();
      _syncTicker();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      if (error.isNetworkFailure &&
          owner != null &&
          owner.role == UserRole.teacher) {
        final cached = await readCachedSession(
          database,
          owner.id,
          widget.sessionId,
        );
        if (!mounted) return;
        if (cached?.teacherId == owner.id) {
          final section = await readCachedSection(
            database,
            owner.id,
            cached!.sectionId,
          );
          final queued = await activations.read(owner.id, cached.id);
          if (!mounted) return;
          if (section?.subjectArchivedAt == null) {
            final displayed = activations.localSession(cached, queued);
            setState(() {
              _session = displayed;
              _section = section ?? _section;
              _pendingActivation = !cached.isActive && displayed.isActive;
              _activationSyncError = cached.isActive ? null : queued?.lastError;
              _loading = false;
              _error = null;
            });
            _ensurePolling();
            return;
          }
        }
      }
      setState(() {
        _loading = false;
        _error = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load the session: $error';
      });
    } finally {
      _refreshing = false;
      if (_refreshQueued && mounted) {
        _refreshQueued = false;
        unawaited(_refresh());
      }
    }
  }

  void _ensurePolling() {
    final active = _session?.isActive ?? false;
    if (!active) {
      _pollTimer?.cancel();
      _pollTimer = null;
      return;
    }
    _pollTimer ??= Timer.periodic(
      const Duration(seconds: 10),
      (_) => _refresh(),
    );
  }

  /// The school can switch typed and uploaded codes off for every class. Unknown (offline, or an error) means
  /// "offer it": the server still enforces the school's switch.
  Future<void> _loadSchoolSwitches() async {
    try {
      final rows = await ref.read(settingsApiProvider).getSettings();
      if (!mounted) return;
      setState(() {
        _codeEntryAvailable = !rows.any(
          (row) => row.key == 'allow_code_entry' && row.value == 'false',
        );
        _schoolTiming = SchoolQrTiming.fromValues({
          for (final row in rows) row.key: row.value,
        });
        for (final row in rows) {
          if (row.key == attendanceEditWindowSetting) {
            _editWindowHours = attendanceEditWindowHours(row.value);
          }
        }
      });
    } on Object {
      // Keep the default.
    }
  }

  Future<void> _generateInPersonQr() async {
    final session = _session;
    final user = ref.read(sessionProvider).user;
    if (session == null || user == null || _busyAction != null) return;
    final settings = await showInPersonQrDialog(
      context,
      initialValidity: session.qrValidityMinutes.clamp(1, 15),
      initialGrace: session.gracePeriodMinutes.clamp(0, 60),
      regenerating: false,
      codeEntryAvailable: _codeEntryAvailable,
      school: _schoolTiming,
    );
    if (settings == null || !mounted) return;
    setState(() => _busyAction = 'activation');
    try {
      final keyService = ref.read(teacherSigningKeyServiceProvider);
      final key = await keyService.getOrCreate(user.id);
      final issuedAtMs = _clock.nowMs(deviceNow: _deviceNow);
      final payload = buildInPersonTokenPayload(
        session: session,
        teacher: user,
        issuedAtMs: issuedAtMs,
        validityMinutes: settings.validityMinutes,
        gracePeriodMinutes: settings.gracePeriodMinutes,
        allowCodeEntry: settings.allowCodeEntry,
      );
      final token = await keyService.signPayload(payload, key);
      final location = await _teacherLocationFix();
      final activation = await _activateWithProvisioningRetry(
        user: user,
        session: session,
        key: key,
        token: token,
        validityMinutes: settings.validityMinutes,
        gracePeriodMinutes: settings.gracePeriodMinutes,
        location: location,
      );
      if (!mounted) return;
      setState(() {
        _session = activation.session;
        _pendingActivation = activation.pending;
        _activationSyncError = null;
      });
      if (activation.pending) {
        CampusToast.showIn(
          context,
          'QR ready. Activation saved on this phone.',
          tone: CampusToastTone.success,
        );
        _ensurePolling();
        return;
      }
      CampusToast.showIn(
        context,
        'QR armed for ${settings.validityMinutes} min '
        '(${settings.gracePeriodMinutes} min grace).',
        tone: CampusToastTone.success,
      );
      await _refresh();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to generate the QR: $error',
        tone: CampusToastTone.error,
      );
    } finally {
      if (mounted) setState(() => _busyAction = null);
    }
  }

  Future<({Session session, bool pending})> _activateWithProvisioningRetry({
    required User user,
    required Session session,
    required TeacherSigningKey key,
    required String token,
    required int validityMinutes,
    required int gracePeriodMinutes,
    required TeacherActivationLocation? location,
  }) async {
    final provisioner = ref.read(teacherKeyProvisionerProvider);
    final api = ref.read(sessionsApiProvider);
    final activations = ref.read(facultyQrActivationQueueProvider);
    final deviceNow = _deviceNow;
    await provisioner.ensure(user: user, session: session, key: key);
    Future<({Session session, bool pending})> send(
      TeacherActivationLocation? fix, {
      bool queueOnFailure = true,
    }) async {
      try {
        final activated = await api.activateSession(
          session.id,
          validityMinutes: validityMinutes,
          gracePeriodMinutes: gracePeriodMinutes,
          token: token,
          offlineProof: session.qrIssuerPublicKey != null,
          teacherLocation: fix,
        );
        try {
          await activations.complete(user.id, activated, token);
        } on Object catch (error) {
          debugPrint('Unable to cache professor activation: $error');
        }
        return (session: activated, pending: false);
      } on ApiRequestError catch (error) {
        if (!queueOnFailure || !error.isNetworkFailure) rethrow;
        final local = await activations.save(
          userId: user.id,
          session: session,
          token: token,
          signingPublicKey: key.publicKey,
          deviceNow: deviceNow(),
          location: fix,
        );
        return (session: local, pending: true);
      }
    }

    try {
      return await send(location);
    } on ApiRequestError catch (error) {
      if (error.isTeacherLocationRejected &&
          error.canRequestOverride == true &&
          location != null &&
          mounted) {
        final confirmed = await showFacultyConfirm(
          context,
          title: 'Activate away from the classroom?',
          message:
              'Your location is ${error.distanceMeters?.round() ?? '?'} m from '
              'the geofence (allowed ${error.allowedDistanceMeters?.round() ?? '?'} m). '
              'Confirming records an activation override in the audit log.',
          confirmLabel: 'Activate anyway',
        );
        if (confirmed) return send(location.copyWith(overrideFlag: true));
        rethrow;
      }
      final signatureIssue =
          error.message.toLowerCase().contains('signature is invalid') ||
          error.message.toLowerCase().contains('signing key');
      if (!signatureIssue) rethrow;
      await provisioner.ensure(
        user: user,
        session: session,
        key: key,
        force: true,
      );
      return send(location, queueOnFailure: false);
    }
  }

  Future<void> _prepareOfflineQr() async {
    final user = ref.read(sessionProvider).user;
    if (user == null || user.role != UserRole.teacher || _busyAction != null) {
      return;
    }
    final api = ref.read(sessionsApiProvider);
    final provisioner = ref.read(teacherKeyProvisionerProvider);
    final keys = ref.read(teacherSigningKeyServiceProvider);
    final database = ref.read(appDatabaseProvider);
    final clock = ref.read(trustedClockProvider.notifier);
    setState(() => _busyAction = 'prepare-qr');
    try {
      final session = await api.getSession(widget.sessionId);
      if (!mounted || ref.read(sessionProvider).user?.id != user.id) return;
      if (session.teacherId != user.id ||
          session.mode != SessionMode.inPerson ||
          session.isActive ||
          session.endedAt != null) {
        throw const ApiRequestError(
          message: 'Open a scheduled in-person session to prepare offline QR.',
          status: 400,
        );
      }
      await clock.refresh();
      final key = await keys.getOrCreate(user.id);
      if (!mounted || ref.read(sessionProvider).user?.id != user.id) return;
      await provisioner.ensure(user: user, session: session, key: key);
      final prepared = await api.getSession(session.id);
      if (!mounted || ref.read(sessionProvider).user?.id != user.id) return;
      if (prepared.teacherPublicKey != key.publicKey) {
        throw const ApiRequestError(
          message: 'The signing key changed. Prepare this phone again.',
          status: 409,
        );
      }
      await database.upsertSessions(user.id, [prepared]);
      if (!mounted) return;
      setState(() => _session = prepared);
      CampusToast.showIn(
        context,
        'This phone is ready to generate QR offline.',
        tone: CampusToastTone.success,
      );
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        error.isNetworkFailure
            ? 'Connect to prepare this phone for offline QR.'
            : error.message,
        tone: CampusToastTone.error,
      );
    } on Object catch (_) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Could not prepare this phone for offline QR.',
        tone: CampusToastTone.error,
      );
    } finally {
      if (mounted) setState(() => _busyAction = null);
    }
  }

  Future<void> _armCheckpoint(
    CheckpointType checkpoint, {
    bool regenerate = false,
  }) async {
    final session = _session;
    final user = ref.read(sessionProvider).user;
    if (session == null || user == null || _busyAction != null) return;
    final remembered = checkpoint == CheckpointType.start
        ? _startPinPlain
        : _endPinPlain;
    final settings = await showCheckpointQrDialog(
      context,
      isStart: checkpoint == CheckpointType.start,
      regenerating: regenerate,
      initialValiditySeconds:
          (checkpoint == CheckpointType.start
              ? session.startQrValiditySeconds
              : session.endQrValiditySeconds) ??
          _schoolTiming.onlineMinutes * 60,
      initialGraceMinutes:
          session.startGraceMinutes ?? _schoolTiming.onlineGraceMinutes,
      rememberedPin: remembered,
      school: _schoolTiming,
    );
    if (settings == null || !mounted) return;
    setState(() => _busyAction = '${checkpoint.wire}-qr');
    try {
      final keyService = ref.read(teacherSigningKeyServiceProvider);
      final key = await keyService.getOrCreate(user.id);
      final pinHash = settings.pinRequired && settings.pin != null
          ? (await hashMeetingPin(settings.pin!)).serialized
          : null;
      final payload = buildCheckpointTokenPayload(
        session: session,
        teacher: user,
        issuedAtMs: _clock.nowMs(deviceNow: _deviceNow),
        checkpoint: checkpoint,
        validitySeconds: settings.validitySeconds,
        graceMinutes: settings.graceMinutes,
        pinHash: pinHash,
      );
      final token = await keyService.signPayload(payload, key);
      final provisioner = ref.read(teacherKeyProvisionerProvider);
      final api = ref.read(sessionsApiProvider);
      await provisioner.ensure(user: user, session: session, key: key);
      Future<Session> send({required bool forceProvision}) async {
        if (forceProvision) {
          await provisioner.ensure(
            user: user,
            session: session,
            key: key,
            force: true,
          );
        }
        return api.activateCheckpoint(
          GenerateCheckpointQrInput(
            sessionId: session.id,
            checkpoint: checkpoint,
            validitySeconds: settings.validitySeconds,
            graceMinutes: checkpoint == CheckpointType.start
                ? settings.graceMinutes
                : null,
            regenerate: regenerate ? true : null,
          ),
          token: token,
          offlineProof: session.qrIssuerPublicKey != null,
        );
      }

      Session armed;
      try {
        armed = await send(forceProvision: false);
      } on ApiRequestError catch (error) {
        final signatureIssue =
            error.message.toLowerCase().contains('signature is invalid') ||
            error.message.toLowerCase().contains('signing key');
        if (!signatureIssue) rethrow;
        armed = await send(forceProvision: true);
      }
      if (!mounted) return;
      setState(() {
        _session = armed;
        if (checkpoint == CheckpointType.start) {
          _startPinPlain = settings.pinRequired ? settings.pin : null;
        } else {
          _endPinPlain = settings.pinRequired ? settings.pin : null;
        }
      });
      CampusToast.showIn(
        context,
        '${checkpoint == CheckpointType.start ? 'Start' : 'End'} QR armed '
        'for ${settings.validitySeconds}s'
        '${settings.pinRequired ? ' — announce PIN ${settings.pin}' : ''}.',
        tone: CampusToastTone.success,
      );
      await _refresh();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } catch (error) {
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Unable to arm the checkpoint: $error',
        tone: CampusToastTone.error,
      );
    } finally {
      if (mounted) setState(() => _busyAction = null);
    }
  }

  Future<TeacherActivationLocation?> _teacherLocationFix() async {
    try {
      if (!await Geolocator.isLocationServiceEnabled()) return null;
      final permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        return null;
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 8),
        ),
      );
      return TeacherActivationLocation(
        latitude: position.latitude,
        longitude: position.longitude,
      );
    } catch (_) {
      return null;
    }
  }

  Future<void> _endSession() async {
    final session = _session;
    if (session == null || _busyAction != null) return;
    final rows = buildCockpitRoster(students: _students, records: _records);
    final summary = summarizeRoster(rows);
    final confirmed = await confirmEndSession(
      context,
      online: session.mode == SessionMode.online,
      present: summary.present,
      late: summary.late,
      absent: summary.absent,
      pendingCount: summary.pending,
    );
    if (!confirmed || !mounted) return;
    setState(() => _busyAction = 'end');
    try {
      final ended = await ref.read(sessionsApiProvider).endSession(session.id);
      if (!mounted) return;
      setState(() {
        _session = ended;
        _startPinPlain = null;
        _endPinPlain = null;
        _finale = null;
      });
      CampusToast.showIn(
        context,
        'Session ended. Attendance is final.',
        tone: CampusToastTone.success,
      );
      await _refresh();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } finally {
      if (mounted) setState(() => _busyAction = null);
    }
  }

  /// Why marks cannot be changed by hand right now, or null when they can:
  /// while the class runs and for the super admin's window after it.
  String? _handEditClosedReason(Session session) {
    if (session.isActive) return null;
    // Same rule as the website and the server: marks can be set until the
    // correction window after the class closes.
    final recorded = isAttendanceRecorded(
      date: session.date,
      endTime: session.endTime,
      endedAt: session.endedAt,
      windowHours: _editWindowHours,
      now: DateTime.now(),
    );
    return recorded ? attendanceRecordedMessage : null;
  }

  String _completedEditNote(Session session) {
    final deadline = attendanceEditDeadline(
      date: session.date,
      endTime: session.endTime,
      endedAt: session.endedAt,
      windowHours: _editWindowHours,
    );
    if (deadline == null) return 'Attendance is final.';
    if (DateTime.now().isAfter(deadline)) {
      return 'Attendance is recorded: a mark changes only through a dispute '
          'or an excuse.';
    }
    return 'You can still correct marks (tap a student) until '
        '${formatDateTime(deadline.toUtc().toIso8601String())}.';
  }

  Future<void> _changeStatus(CockpitRosterRow tapped) async {
    if (_pendingActivation) return;
    var row = tapped;
    var session = _session;
    if (session == null || _busyAction != null) return;
    final closed = _handEditClosedReason(session);
    if (closed != null) {
      CampusToast.showIn(context, closed, tone: CampusToastTone.warning);
      return;
    }
    // FLF-08: `disputed`/`excused` rows are owned by their queues. Cycling them
    // here silently rewrote a state a student or officer is waiting on.
    if (!isManualCycleStatus(row.status)) {
      final queue = row.status == AttendanceStatus.disputed
          ? 'dispute'
          : 'excuse';
      CampusToast.showIn(
        context,
        '${row.studentName} is ${attendanceStatusLabels[row.status]!.toLowerCase()} '
        '— resolve this through the $queue queue.',
        tone: CampusToastTone.warning,
      );
      return;
    }
    final next = await showStatusChangeDialog(
      context,
      studentName: row.studentName,
      subject: 'this class meeting',
      current: row.status,
    );
    if (next == null || !mounted) return;
    // A scan or the class ending may have arrived while the question was open.
    session = _session;
    if (session == null ||
        _handEditClosedReason(session) != null ||
        _busyAction != null) {
      CampusToast.showIn(
        context,
        'The session changed. Nothing was saved.',
        tone: CampusToastTone.warning,
      );
      return;
    }
    final latest = buildCockpitRoster(
      students: _students,
      records: _records,
    ).where((candidate) => candidate.studentId == row.studentId);
    if (latest.isEmpty || latest.first.status != row.status) {
      CampusToast.showIn(
        context,
        "${row.studentName}'s status just changed. Check it and try again.",
        tone: CampusToastTone.warning,
      );
      return;
    }
    row = latest.first;
    final existing = row.record;
    if (existing != null) {
      final optimistic = existing.copyWith(status: next, manuallySet: true);
      setState(() {
        _records = [
          for (final record in _records)
            if (record.id == existing.id) optimistic else record,
        ];
        _busyAction = 'override:${row.studentId}';
      });
      try {
        await ref
            .read(attendanceApiProvider)
            .updateAttendanceStatus(existing.id, next);
        if (!mounted) return;
        CampusToast.showIn(
          context,
          '${row.studentName} → ${attendanceStatusLabels[next]}',
          tone: CampusToastTone.info,
        );
      } on ApiRequestError catch (error) {
        if (!mounted) return;
        CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
      } finally {
        if (mounted) {
          setState(() => _busyAction = null);
          await _refresh();
        }
      }
      return;
    }

    final now = _clock.now(deviceNow: _deviceNow);
    final optimistic = AttendanceRecord(
      id: const Uuid().v4(),
      sessionId: session.id,
      sectionId: session.sectionId,
      studentId: row.studentId,
      studentName: row.studentName,
      timestamp: now.toIso8601String(),
      status: next,
      coordinates: const AttendanceCoordinates(latitude: null, longitude: null),
      isSynced: true,
      syncedAt: now.toIso8601String(),
      manuallySet: true,
    );
    setState(() {
      _records = [..._records, optimistic];
      _busyAction = 'override:${row.studentId}';
    });
    try {
      await ref.read(attendanceApiProvider).addAttendanceRecord(optimistic);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${row.studentName} → ${attendanceStatusLabels[next]}',
        tone: CampusToastTone.info,
      );
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    } finally {
      if (mounted) {
        setState(() => _busyAction = null);
        await _refresh();
      }
    }
  }

  Future<void> _downloadSessionAttendance(String format) async {
    try {
      final download = await ref
          .read(docsApiProvider)
          .sessionAttendance(widget.sessionId, format: format);
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = _session;
    final tokens = BrandTheme.of(context);
    final rows = buildCockpitRoster(students: _students, records: _records);
    final summary = summarizeRoster(rows);
    final visible = filterRoster(rows, _filter);
    final online = session?.mode == SessionMode.online;
    // Incomplete is an online class's live state (one of the two QR codes
    // scanned); a face-to-face class shows it only for an old record.
    final showIncomplete =
        online || rows.any((row) => row.status == AttendanceStatus.incomplete);
    final filters = CockpitStatusFilter.values
        .where(
          (filter) =>
              filter != CockpitStatusFilter.incomplete || showIncomplete,
        )
        .toList(growable: false);
    final activeToken = session == null
        ? null
        : online
        ? (_checkpointTab == CheckpointType.start
              ? session.startQrToken
              : session.endQrToken)
        : session.qrToken;
    final activeExpiry = session == null
        ? null
        : online
        ? (_checkpointTab == CheckpointType.start
              ? session.startTokenExpiresAt
              : session.endTokenExpiresAt)
        : session.qrTokenExpiresAt;
    final activePin = online
        ? (_checkpointTab == CheckpointType.start
              ? _startPinPlain
              : _endPinPlain)
        : null;
    final startArmed = (session?.startQrToken ?? '').isNotEmpty;
    final endArmed = (session?.endQrToken ?? '').isNotEmpty;
    final section = _section;
    // A session is closed for good once it ended or its class date has passed:
    // no QR can be armed and attendance is final.
    final completed =
        session != null &&
        !session.isActive &&
        (session.endedAt != null ||
            session.date.compareTo(formatCampusDate()) < 0);

    return FacultyScaffold(
      title: session?.subjectName ?? 'Session',
      subtitle: section == null
          ? null
          : formatSectionHeading(
              section: section.section,
              course: section.course,
            ),
      showDefaultActions: false,
      actions: [
        IconButton(
          tooltip: 'Refresh roster',
          onPressed: _refresh,
          icon: const Icon(Icons.refresh),
        ),
        PopupMenuButton<String>(
          tooltip: 'Session exports',
          icon: const Icon(Icons.ios_share),
          onSelected: (value) {
            if (value == 'csv' || value == 'pdf') {
              _downloadSessionAttendance(value);
            } else if (value == 'form') {
              downloadClassMonitoringForm(context, ref, widget.sessionId);
            }
          },
          itemBuilder: (context) => const [
            PopupMenuItem<String>(value: 'csv', child: Text('Attendance CSV')),
            PopupMenuItem<String>(value: 'pdf', child: Text('Attendance PDF')),
            PopupMenuItem<String>(
              value: 'form',
              child: Text('Class monitoring form'),
            ),
          ],
        ),
      ],
      body: _loading
          ? const FacultyLoading(label: 'Loading the cockpit.')
          : _error != null && session == null
          ? FacultyError(
              message: _error!,
              onRetry: () => _refresh(initial: true),
            )
          : session == null
          ? const FacultyEmptyState(title: 'Session not found')
          : FacultyPageBody(
              refresh: _refresh,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  CampusCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                session.subjectName,
                                style: Theme.of(context).textTheme.titleMedium
                                    ?.copyWith(fontWeight: FontWeight.w700),
                              ),
                            ),
                            FacultyPill(
                              label: session.isActive
                                  ? (session.endedAt != null ? 'ENDED' : 'LIVE')
                                  : (completed ? 'COMPLETED' : 'SCHEDULED'),
                              background: session.isActive
                                  ? tokens.gold
                                  : (completed ? tokens.campus : tokens.maroon),
                              foreground: session.isActive
                                  ? tokens.deepMaroon
                                  : (completed
                                        ? tokens.onSurface
                                        : Colors.white),
                              border: session.isActive
                                  ? tokens.gold
                                  : tokens.borderSubtle,
                            ),
                          ],
                        ),
                        const SizedBox(height: 4),
                        Text(
                          '${formatDisplayDate(session.date)} · '
                          '${formatTime(session.startTime)} – '
                          '${formatTime(session.endTime)}'
                          '${(session.room ?? '').trim().isEmpty ? '' : ' · ${session.room}'}',
                          style: Theme.of(
                            context,
                          ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            FacultyPill(
                              label: modeLabel(session.mode),
                              icon: session.mode == SessionMode.online
                                  ? Icons.videocam_outlined
                                  : Icons.location_on_outlined,
                            ),
                            if (_realtimeConnected)
                              FacultyPill(
                                label: 'LIVE SYNC',
                                icon: Icons.bolt,
                                background: tokens.campus,
                              ),
                            FacultyPill(
                              label:
                                  'P${summary.present} L${summary.late} '
                                  'A${summary.absent} ?${summary.pending}',
                            ),
                            if (summary.incomplete > 0)
                              FacultyPill(
                                label: 'INC ${summary.incomplete}',
                                icon: Icons.timelapse,
                              ),
                            if (summary.disputed > 0)
                              FacultyPill(
                                label: 'DSP ${summary.disputed}',
                                icon: Icons.gavel_outlined,
                                background: tokens.gold,
                                foreground: tokens.deepMaroon,
                                border: tokens.gold,
                              ),
                            if (summary.excused > 0)
                              FacultyPill(
                                label: 'EXC ${summary.excused}',
                                icon: Icons.event_available_outlined,
                              ),
                            if (_deniedCount > 0)
                              FacultyPill(
                                label: '$_deniedCount denied',
                                icon: Icons.block,
                                background: tokens.deepMaroon,
                                foreground: Colors.white,
                                border: tokens.gold,
                              ),
                          ],
                        ),
                        if (_lastUpdated != null) ...[
                          const SizedBox(height: 6),
                          Text(
                            'Updated ${secondsSince(_lastUpdated!.toIso8601String(), now: _clock.now(deviceNow: _deviceNow)) ?? 0}s ago',
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.muted),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (_finale != null) ...[
                    const SizedBox(height: 10),
                    CampusCard(
                      color: tokens.deepMaroon,
                      borderColor: tokens.gold,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'SESSION FINALE',
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(
                                  color: tokens.gold,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 0.8,
                                ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            _finale!.counts.entries
                                .map(
                                  (entry) => '${entry.key.wire} ${entry.value}',
                                )
                                .join(' · '),
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: Colors.white),
                          ),
                        ],
                      ),
                    ),
                  ],
                  if (showsRoomCard(
                    session,
                    _clock.now(deviceNow: _deviceNow),
                  )) ...[
                    const SizedBox(height: 12),
                    SessionRoomCard(
                      session: session,
                      now: _clock.now(deviceNow: _deviceNow),
                    ),
                  ],
                  if (session.mode == SessionMode.online) ...[
                    const SizedBox(height: 12),
                    OnlineMeetingCard(
                      session: session,
                      onEdit: () async {
                        final saved = await showClassDetailsSheet(
                          context,
                          sessionId: session.id,
                          label:
                              '${formatDisplayDate(session.date)} · '
                              '${formatTimeRange(session.startTime, session.endTime)}',
                        );
                        if (!saved || !mounted) return;
                        await _refresh();
                      },
                    ),
                  ],
                  // The class list with check-in times, once a class was held.
                  if (session.isActive ||
                      session.endedAt != null ||
                      _records.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    ClassMonitoringFormCard(
                      sessionId: session.id,
                      label:
                          '${formatDisplayDate(session.date)} · '
                          '${formatTimeRange(session.startTime, session.endTime)}',
                    ),
                  ],
                  const SizedBox(height: 12),
                  if (completed)
                    CampusCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            children: [
                              Icon(
                                Icons.check_circle_outline,
                                size: 18,
                                color: tokens.isDark
                                    ? tokens.gold
                                    : tokens.maroon,
                              ),
                              const SizedBox(width: 6),
                              Expanded(
                                child: Text(
                                  'SESSION COMPLETED',
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(
                                        fontWeight: FontWeight.w800,
                                        letterSpacing: 0.8,
                                      ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Text(
                            '${_completedEditNote(session)} No QR can be '
                            'armed. Export the full record — every student '
                            'with their status and check-in time — as CSV '
                            'or PDF.',
                            key: const ValueKey<String>(
                              'cockpit-attendance-edit-state',
                            ),
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.muted),
                          ),
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              Expanded(
                                child: CampusButton(
                                  key: const ValueKey<String>(
                                    'cockpit-export-csv',
                                  ),
                                  label: 'Export CSV',
                                  icon: Icons.table_view_outlined,
                                  variant: CampusButtonVariant.outline,
                                  onPressed: () =>
                                      _downloadSessionAttendance('csv'),
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: CampusButton(
                                  key: const ValueKey<String>(
                                    'cockpit-export-pdf',
                                  ),
                                  label: 'Export PDF',
                                  icon: Icons.picture_as_pdf_outlined,
                                  onPressed: () =>
                                      _downloadSessionAttendance('pdf'),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    )
                  else
                    CampusCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (online && session.isActive) ...[
                            FacultyTabs(
                              labels: [
                                'Start checkpoint${startArmed ? ' · armed' : ''}',
                                'End checkpoint${endArmed ? ' · armed' : ''}',
                              ],
                              selectedIndex:
                                  _checkpointTab == CheckpointType.start
                                  ? 0
                                  : 1,
                              onSelected: (index) => setState(() {
                                _checkpointTab = index == 0
                                    ? CheckpointType.start
                                    : CheckpointType.end;
                              }),
                            ),
                            const SizedBox(height: 10),
                          ],
                          QrTokenPanel(
                            label: online && session.isActive
                                ? _checkpointTab == CheckpointType.start
                                      ? 'Start-of-class code'
                                      : 'End-of-class code'
                                : 'Class code',
                            token: activeToken,
                            expiresAtIso: activeExpiry,
                            clock: _clock,
                            deviceNow: _deviceNow,
                            onCopy: () => copyToClipboard(
                              context,
                              shortClassCode(activeToken ?? ''),
                              label: 'Class code copied.',
                            ),
                            onShare: () => shareQrPicture(
                              context,
                              token: activeToken ?? '',
                              subjectName: session.subjectName,
                              online: online,
                              pin: activePin,
                            ),
                            onFullscreen: () => showTokenFullscreen(
                              context,
                              title:
                                  '${session.subjectName} · ${formatDisplayDate(session.date)}',
                              token: activeToken ?? '',
                              pin: activePin,
                              expiresAtIso: activeExpiry,
                              clock: _clock,
                              deviceNow: _deviceNow,
                              onCopy: () => copyToClipboard(
                                context,
                                shortClassCode(activeToken ?? ''),
                                label: 'Class code copied.',
                              ),
                              onShare: () => shareQrPicture(
                                context,
                                token: activeToken ?? '',
                                subjectName: session.subjectName,
                                online: online,
                                pin: activePin,
                              ),
                            ),
                            note: online
                                ? 'Online checkpoints collect no location '
                                      '(RA 10173). The meeting PIN blocks '
                                      'forwarded screenshots.'
                                : null,
                          ),
                          if (activePin != null && activePin.isNotEmpty) ...[
                            const SizedBox(height: 8),
                            CampusBadge(
                              label: 'PIN $activePin — announce aloud',
                              background: tokens.gold,
                              foreground: tokens.deepMaroon,
                              border: tokens.gold,
                              icon: Icons.pin_outlined,
                            ),
                          ],
                          const SizedBox(height: 12),
                          if (_pendingActivation)
                            const Text(
                              'Activation saved on this phone. It will sync when you reconnect.',
                            )
                          else if (_activationSyncError != null)
                            Text(
                              'Activation could not sync. $_activationSyncError',
                            ),
                          if (!session.isActive && session.endedAt != null)
                            Text(
                              'This session is closed. Attendance is final and '
                              'manual overrides are disabled.',
                              style: Theme.of(context).textTheme.bodySmall
                                  ?.copyWith(color: tokens.muted),
                            )
                          else if (!online) ...[
                            if (!session.isActive) ...[
                              CampusButton(
                                label: 'Start class & generate QR',
                                icon: Icons.play_arrow,
                                loading: _busyAction == 'activation',
                                onPressed: _busyAction == null
                                    ? _generateInPersonQr
                                    : null,
                              ),
                              TextButton(
                                onPressed: _busyAction == null
                                    ? _prepareOfflineQr
                                    : null,
                                child: const Text(
                                  'Prepare phone for offline QR',
                                ),
                              ),
                            ] else
                              CampusButton(
                                label: 'End session',
                                variant: CampusButtonVariant.destructive,
                                icon: Icons.stop_circle_outlined,
                                loading: _busyAction == 'end',
                                onPressed:
                                    _busyAction == null && !_pendingActivation
                                    ? _endSession
                                    : null,
                              ),
                          ] else ...[
                            Row(
                              children: [
                                if (_checkpointTab == CheckpointType.start)
                                  Expanded(
                                    child: CampusButton(
                                      label: startArmed
                                          ? 'Regenerate start QR'
                                          : 'Start class & generate QR',
                                      icon: startArmed
                                          ? Icons.refresh
                                          : Icons.play_arrow,
                                      loading: _busyAction == 'start-qr',
                                      onPressed: _busyAction == null
                                          ? () => _armCheckpoint(
                                              CheckpointType.start,
                                              regenerate: startArmed,
                                            )
                                          : null,
                                    ),
                                  )
                                else
                                  Expanded(
                                    child: CampusButton(
                                      label: endArmed
                                          ? 'Regenerate end QR'
                                          : 'Generate end QR',
                                      icon: endArmed
                                          ? Icons.refresh
                                          : Icons.stop_circle_outlined,
                                      loading: _busyAction == 'end-qr',
                                      onPressed:
                                          _busyAction == null &&
                                              (startArmed || session.isActive)
                                          ? () => _armCheckpoint(
                                              CheckpointType.end,
                                              regenerate: endArmed,
                                            )
                                          : null,
                                    ),
                                  ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: CampusButton(
                                    label: 'End session',
                                    variant: CampusButtonVariant.destructive,
                                    icon: Icons.stop_circle_outlined,
                                    loading: _busyAction == 'end',
                                    onPressed: _busyAction == null
                                        ? _endSession
                                        : null,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            Text(
                              session.pinRequired
                                  ? 'Meeting PIN required on every armed checkpoint.'
                                  : 'No meeting PIN is required for this session yet.',
                              style: Theme.of(context).textTheme.bodySmall
                                  ?.copyWith(color: tokens.muted),
                            ),
                          ],
                        ],
                      ),
                    ),
                  const SizedBox(height: 14),
                  FacultySectionTitle(
                    title: 'Roster (${rows.length})',
                    trailing: TextButton(
                      onPressed: session.isActive ? _endSession : null,
                      child: const Text('End'),
                    ),
                  ),
                  FacultyTabs(
                    labels: filters
                        .map((filter) => cockpitStatusFilterLabels[filter]!)
                        .toList(growable: false),
                    selectedIndex: filters
                        .indexOf(_filter)
                        .clamp(0, filters.length - 1),
                    onSelected: (index) =>
                        setState(() => _filter = filters[index]),
                  ),
                  if (online) ...<Widget>[
                    const SizedBox(height: 6),
                    Text(
                      'Incomplete: scanned one of the two QR codes. Present '
                      '(or late) once they scan the other; absent if the '
                      'class ends first.',
                      key: const ValueKey<String>('incomplete-explainer'),
                      style: Theme.of(
                        context,
                      ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                    ),
                  ],
                  const SizedBox(height: 8),
                  if (visible.isEmpty)
                    FacultyEmptyState(
                      title: 'No students in this filter',
                      message: rows.isEmpty
                          ? 'The roster is empty. Enroll students from the '
                                'section page.'
                          : null,
                      icon: Icons.people_outline,
                    )
                  else
                    for (final row in visible)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: CampusCard(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 8,
                          ),
                          onTap: () => _changeStatus(row),
                          child: Row(
                            children: [
                              NameMonogram(row.studentName, size: 34),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Flexible(
                                          child: Text(
                                            row.studentName,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: Theme.of(context)
                                                .textTheme
                                                .bodyMedium
                                                ?.copyWith(
                                                  fontWeight: FontWeight.w600,
                                                ),
                                          ),
                                        ),
                                        if (row.record?.importId != null)
                                          const Padding(
                                            padding: EdgeInsets.only(left: 4),
                                            child: Tooltip(
                                              message: 'Imported by professor',
                                              child: Icon(
                                                Icons.upload_file,
                                                size: 13,
                                                semanticLabel:
                                                    'Imported by professor',
                                              ),
                                            ),
                                          )
                                        else if (row.record?.manuallySet ??
                                            false)
                                          Padding(
                                            padding: const EdgeInsets.only(
                                              left: 4,
                                            ),
                                            child: Tooltip(
                                              message:
                                                  'Manually set by professor',
                                              child: Icon(
                                                Icons.edit_outlined,
                                                size: 13,
                                                color: tokens.muted,
                                              ),
                                            ),
                                          ),
                                      ],
                                    ),
                                    Text(
                                      row.studentNumber ?? '',
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodySmall
                                          ?.copyWith(color: tokens.muted),
                                    ),
                                    if (online &&
                                        (row.record?.checkInStatus != null ||
                                            row.record?.checkOutStatus !=
                                                null)) ...[
                                      const SizedBox(height: 4),
                                      Wrap(
                                        spacing: 4,
                                        runSpacing: 4,
                                        children: [
                                          if (row.record?.checkInStatus
                                              case final checkIn?)
                                            CampusStatusBadge(
                                              status: checkIn,
                                              label:
                                                  'IN ${attendanceStatusLabels[checkIn]}',
                                              dense: true,
                                            ),
                                          if (row.record?.checkOutStatus
                                              case final checkOut?)
                                            CampusStatusBadge(
                                              status: checkOut,
                                              label:
                                                  'OUT ${attendanceStatusLabels[checkOut]}',
                                              dense: true,
                                            ),
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                              IconButton(
                                tooltip: 'Open student',
                                onPressed: section == null
                                    ? null
                                    : () => context.push(
                                        '/faculty/students/${row.studentId}'
                                        '?sectionId=${Uri.encodeComponent(section.id)}',
                                      ),
                                icon: Icon(
                                  Icons.chevron_right,
                                  color: tokens.muted,
                                  size: 18,
                                ),
                              ),
                              CampusStatusBadge(status: row.status),
                            ],
                          ),
                        ),
                      ),
                  const SizedBox(height: 14),
                  CockpitProofsSection(
                    sessionId: widget.sessionId,
                    sectionId: session.sectionId,
                    date: session.date,
                    online: online || session.heldOnline,
                  ),
                  if (online || session.heldOnline) ...<Widget>[
                    const SizedBox(height: 14),
                    MeetingAttendanceSection(
                      sessionId: widget.sessionId,
                      meetingLink: session.meetingLink,
                    ),
                  ],
                  const SizedBox(height: 14),
                  CockpitDeniedAttemptsSection(sessionId: widget.sessionId),
                ],
              ),
            ),
    );
  }
}

/// ── B-17: denied-attempts log (RN radar-lite parity) ───────────────────────

/// Denied scan attempts for one cockpit session, fetched through the existing
/// `GET /attendance/attempts?sessionId=` binding (`AttendanceApi.getScanAttempts`).
/// The cockpit state invalidates this family on mount and on every
/// `attendance:anomaly` event; the section refetches itself when expanded.
final cockpitDeniedAttemptsProvider = FutureProvider.autoDispose
    .family<List<ScanAttemptView>, String>((ref, sessionId) async {
      final attempts = await ref
          .watch(attendanceApiProvider)
          .getScanAttempts(sessionId: sessionId);
      return deniedAttemptsFrom(attempts);
    });

/// Denied-only projection, newest first (the radar ignores accepted rows).
List<ScanAttemptView> deniedAttemptsFrom(List<ScanAttemptView> attempts) {
  final denied = attempts
      .where((attempt) => attempt.outcome == ScanAttemptOutcome.denied)
      .toList(growable: false);
  denied.sort((a, b) => a.timestamp.compareTo(b.timestamp));
  return List<ScanAttemptView>.unmodifiable(denied.reversed);
}

/// A check-in sent from a phone running a fake-location app.
bool isFakeGpsAttempt(ScanAttemptView attempt) =>
    attempt.denialReason == 'mocked_location';

int fakeGpsCount(List<ScanAttemptView> attempts) =>
    attempts.where(isFakeGpsAttempt).length;

/// Humanized denial reasons (RN dispute-rail copy where one exists; unknown
/// reasons degrade to underscore-humanized strings like web `humanizeReason`).
String? deniedAttemptReasonLabel(String? reason) {
  if (reason == null || reason.isEmpty) return null;
  return switch (reason) {
    'session_inactive' => 'Session is not armed',
    'not_enrolled' => 'Not enrolled in this section',
    'qr_expired' => 'Expired QR',
    'token_mismatch' => 'QR code from another class',
    'rate_limited' => 'Too many attempts',
    'mocked_location' => 'Fake GPS (mock location) · refused',
    'suspicious_coordinates' => 'Suspicious GPS · unusual jump',
    'outside_geofence' => 'Outside the class area',
    'geofence_uncertain' => 'Location may be outside the class area',
    'missing_geofence' => 'This session has no geofence configured',
    'poor_location_accuracy' => 'Location accuracy too poor',
    'stale_location' => 'Location fix is stale',
    'missing_location' => 'No location evidence',
    'rooted_device' => 'Rooted / jailbroken device',
    'hook_detected' => 'Hooking tool detected',
    'emulator_detected' => 'Android emulator detected',
    'concurrent_session_conflict' => 'Concurrent session',
    'duplicate' => 'Duplicate submission',
    'client_attempt_conflict' => 'Replayed client attempt id',
    'replayed_rejection' => 'Replayed rejection',
    'pin_incorrect' => 'Wrong meeting PIN',
    'pin_mismatch' => 'Meeting PIN state mismatch',
    'pin_required' => 'Meeting PIN required',
    'pin_locked' => 'PIN attempts locked',
    _ => reason.replaceAll('_', ' '),
  };
}

/// Distance copy in the web radar voice (`124m away · 74m outside geofence`).
String? deniedDistanceCopy({
  required double? distanceMeters,
  required double? geofenceRadiusMeters,
}) {
  final distance = distanceMeters;
  final radius = geofenceRadiusMeters;
  final parts = <String>[
    if (distance != null) '${distance.round()}m away',
    if (distance != null && radius != null && distance > radius)
      '${(distance - radius).round()}m past the class area',
  ];
  if (parts.isEmpty) return null;
  return parts.join(' · ');
}

/// `now`, `4m ago`, `1h ago`, `Nov 9` relative label for attempt rows.
String deniedAttemptRelativeTime(String timestampIso, {required DateTime now}) {
  final parsed = DateTime.tryParse(timestampIso);
  if (parsed == null) return '';
  final difference = now.toUtc().difference(parsed.toUtc());
  if (difference < const Duration(minutes: 1)) return 'now';
  if (difference < const Duration(hours: 1)) {
    return '${difference.inMinutes}m ago';
  }
  if (difference < const Duration(hours: 24)) {
    return '${difference.inHours}h ago';
  }
  final month = getMonthName(parsed.month - 1);
  return '$month ${parsed.day}';
}

/// Collapsible live diagnostics rail for the cockpit: `DENIED ATTEMPTS (n)`.
/// Rows mirror the RN radar-lite log: student, humanized denial reason, and
/// the distance/radius copy from the server-side scan attempt record.
class CockpitDeniedAttemptsSection extends ConsumerStatefulWidget {
  const CockpitDeniedAttemptsSection({
    super.key,
    required this.sessionId,
    this.now,
    this.initiallyOpen = false,
  });

  final String sessionId;

  /// Injectable clock for tests; defaults to the device wall clock (labels
  /// only — the attempt timestamps come from the server).
  final DateTime Function()? now;
  final bool initiallyOpen;

  @override
  ConsumerState<CockpitDeniedAttemptsSection> createState() =>
      _CockpitDeniedAttemptsSectionState();
}

class _CockpitDeniedAttemptsSectionState
    extends ConsumerState<CockpitDeniedAttemptsSection> {
  late bool _open = widget.initiallyOpen;

  void _toggle() {
    final wasClosed = !_open;
    setState(() => _open = !_open);
    if (wasClosed) {
      ref.invalidate(cockpitDeniedAttemptsProvider(widget.sessionId));
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final attemptsAsync = ref.watch(
      cockpitDeniedAttemptsProvider(widget.sessionId),
    );
    final attempts = attemptsAsync.value ?? const <ScanAttemptView>[];
    final now = (widget.now ?? DateTime.now)();
    final theme = Theme.of(context);

    return CampusCard(
      key: const ValueKey('cockpit-denied-log'),
      padding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          InkWell(
            key: const ValueKey('cockpit-denied-toggle'),
            onTap: _toggle,
            child: Row(
              children: <Widget>[
                Icon(
                  Icons.gpp_bad_outlined,
                  size: 16,
                  color: tokens.isDark ? tokens.gold : tokens.maroon,
                ),
                const SizedBox(width: 6),
                Text(
                  fakeGpsCount(attempts) > 0
                      ? 'DENIED ATTEMPTS (${attempts.length}) · ${fakeGpsCount(attempts)} FAKE GPS'
                      : 'DENIED ATTEMPTS (${attempts.length})',
                  key: const ValueKey('cockpit-denied-count'),
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: tokens.onSurface,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.8,
                  ),
                ),
                const Spacer(),
                Icon(
                  _open ? Icons.expand_less : Icons.expand_more,
                  size: 18,
                  color: tokens.muted,
                ),
              ],
            ),
          ),
          if (_open) ...<Widget>[
            const SizedBox(height: 8),
            if (attemptsAsync.isLoading && attempts.isEmpty)
              Text(
                'Loading denied attempts…',
                style: theme.textTheme.bodySmall?.copyWith(color: tokens.muted),
              )
            else if (attempts.isEmpty)
              Text(
                'No denied scan attempts logged for this session.',
                style: theme.textTheme.bodySmall?.copyWith(color: tokens.muted),
              )
            else
              for (final attempt in attempts.take(20))
                _DeniedAttemptRow(
                  key: ValueKey('cockpit-denied-${attempt.id}'),
                  attempt: attempt,
                  now: now,
                ),
          ],
        ],
      ),
    );
  }
}

class _DeniedAttemptRow extends StatelessWidget {
  const _DeniedAttemptRow({
    super.key,
    required this.attempt,
    required this.now,
  });

  final ScanAttemptView attempt;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final theme = Theme.of(context);
    final reason = deniedAttemptReasonLabel(attempt.denialReason);
    final distanceCopy = deniedDistanceCopy(
      distanceMeters: attempt.distanceMeters,
      geofenceRadiusMeters: attempt.geofenceRadiusMeters,
    );
    final student = attempt.studentName.trim().isNotEmpty
        ? attempt.studentName
        : (attempt.studentNumber?.trim().isNotEmpty == true
              ? attempt.studentNumber!
              : 'A student');
    final fakeGps = isFakeGpsAttempt(attempt);
    const fakeRed = Color(0xFFC62828);
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Container(
        padding: const EdgeInsets.all(8),
        decoration: BoxDecoration(
          color: fakeGps
              ? fakeRed.withValues(alpha: tokens.isDark ? 0.28 : 0.10)
              : tokens.maroon.withValues(alpha: tokens.isDark ? 0.14 : 0.05),
          border: Border(
            left: BorderSide(
              color: fakeGps ? fakeRed : tokens.maroon,
              width: 4,
            ),
          ),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Flexible(
                        child: Text(
                          student,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: theme.textTheme.labelMedium?.copyWith(
                            color: tokens.onSurface,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      if (fakeGps) ...<Widget>[
                        const SizedBox(width: 6),
                        Container(
                          key: ValueKey('cockpit-fake-gps-${attempt.id}'),
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 2,
                          ),
                          color: fakeRed,
                          child: Text(
                            'FAKE GPS',
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.6,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 2),
                  Text(
                    [?reason, ?distanceCopy].join(' · '),
                    style: theme.textTheme.labelSmall?.copyWith(
                      color: tokens.muted,
                    ),
                  ),
                ],
              ),
            ),
            Text(
              deniedAttemptRelativeTime(attempt.timestamp, now: now),
              style: theme.textTheme.labelSmall?.copyWith(color: tokens.muted),
            ),
          ],
        ),
      ),
    );
  }
}
