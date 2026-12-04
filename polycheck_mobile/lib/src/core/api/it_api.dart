import 'api_base.dart';

/// IT coordinator console (`backend/src/it-operations`), mirroring
/// `shared/src/types/it-operations.ts`. Plain classes: read-only views.
class ItAccount {
  const ItAccount({
    required this.id,
    required this.fullName,
    required this.role,
    required this.isActive,
    required this.activeSessions,
    required this.protected,
    this.studentId,
    this.email,
    this.program,
    this.mfaEnabled = false,
    this.isItCoordinator = false,
    this.mustChangePassword = false,
    this.activationPending = false,
    this.deviceBound = false,
    this.deviceCooldownUntil,
    this.lastActiveAt,
    this.createdAt,
    this.mobileSessions = 0,
    this.webSessions = 0,
    this.otherSessions = 0,
  });

  factory ItAccount.fromJson(Map<String, dynamic> json) {
    final devices = asMap(json['devices']);
    int count(String key) => (devices[key] as num?)?.toInt() ?? 0;
    return ItAccount(
      id: '${json['id']}',
      fullName: '${json['fullName'] ?? ''}',
      role: '${json['role'] ?? ''}',
      isActive: json['isActive'] != false,
      activeSessions: (json['activeSessions'] as num?)?.toInt() ?? 0,
      protected: json['protected'] == true,
      studentId: json['studentId'] as String?,
      email: json['email'] as String?,
      program: json['program'] as String?,
      mfaEnabled: json['mfaEnabled'] == true,
      isItCoordinator: json['isItCoordinator'] == true,
      mustChangePassword: json['mustChangePassword'] == true,
      activationPending: json['activationPending'] == true,
      deviceBound: json['deviceBound'] == true,
      deviceCooldownUntil: json['deviceCooldownUntil'] as String?,
      lastActiveAt: json['lastActiveAt'] as String?,
      createdAt: json['createdAt'] as String?,
      mobileSessions: count('mobile'),
      webSessions: count('web'),
      otherSessions: count('unknown'),
    );
  }

  final String id;
  final String fullName;
  final String role;
  final bool isActive;
  final int activeSessions;

  /// IT may not change this account (super admins, other coordinators, you).
  final bool protected;
  final String? studentId;
  final String? email;
  final String? program;
  final bool mfaEnabled;
  final bool isItCoordinator;
  final bool mustChangePassword;

  /// Invited by email and has not set a password yet.
  final bool activationPending;
  final bool deviceBound;
  final String? deviceCooldownUntil;
  final String? lastActiveAt;
  final String? createdAt;
  final int mobileSessions;
  final int webSessions;
  final int otherSessions;
}

class ItSession {
  const ItSession({
    required this.id,
    required this.userName,
    required this.userRole,
    required this.deviceKind,
    required this.createdAt,
    required this.lastActiveAt,
    required this.expiresAt,
    required this.current,
    required this.protected,
    this.userId = '',
    this.deviceLabel,
    this.studentId,
    this.ipAddress,
    this.userAgent,
  });

  factory ItSession.fromJson(Map<String, dynamic> json) => ItSession(
    id: '${json['id']}',
    userId: '${json['userId'] ?? ''}',
    userName: '${json['userName'] ?? ''}',
    userRole: '${json['userRole'] ?? ''}',
    deviceKind: '${json['deviceKind'] ?? 'unknown'}',
    deviceLabel: json['deviceLabel'] as String?,
    createdAt: '${json['createdAt'] ?? ''}',
    lastActiveAt: '${json['lastActiveAt'] ?? ''}',
    expiresAt: '${json['expiresAt'] ?? ''}',
    current: json['current'] == true,
    protected: json['protected'] == true,
    studentId: json['studentId'] as String?,
    ipAddress: json['ipAddress'] as String?,
    userAgent: json['userAgent'] as String?,
  );

  final String id;
  final String userId;
  final String userName;
  final String userRole;

  /// `mobile`, `web` or `unknown`.
  final String deviceKind;

  /// Such as "Chrome on Windows" or "PolyCheck app on Android".
  final String? deviceLabel;
  final String createdAt;
  final String lastActiveAt;
  final String expiresAt;
  final bool current;
  final bool protected;
  final String? studentId;
  final String? ipAddress;
  final String? userAgent;
}

/// The figures at the top of the console (`GET /it/overview`).
class ItOverview {
  const ItOverview({
    required this.accountsTotal,
    required this.students,
    required this.professors,
    required this.disabled,
    required this.mustChangePassword,
    required this.invited,
    required this.staffWithoutTwoStep,
    required this.sessionsTotal,
    required this.peopleSignedIn,
    required this.mobileSessions,
    required this.webSessions,
    required this.startedLast24h,
    required this.twoStepLockouts24h,
    required this.actionsLast7Days,
  });

  factory ItOverview.fromJson(Map<String, dynamic> json) {
    final accounts = asMap(json['accounts']);
    final sessions = asMap(json['sessions']);
    int n(Map<String, dynamic> map, String key) =>
        (map[key] as num?)?.toInt() ?? 0;
    return ItOverview(
      accountsTotal: n(accounts, 'total'),
      students: n(accounts, 'students'),
      professors: n(accounts, 'professors'),
      disabled: n(accounts, 'disabled'),
      mustChangePassword: n(accounts, 'mustChangePassword'),
      invited: n(accounts, 'invited'),
      staffWithoutTwoStep: n(accounts, 'staffWithoutTwoStep'),
      sessionsTotal: n(sessions, 'total'),
      peopleSignedIn: n(sessions, 'people'),
      mobileSessions: n(sessions, 'mobile'),
      webSessions: n(sessions, 'web'),
      startedLast24h: n(sessions, 'startedLast24h'),
      twoStepLockouts24h: n(json, 'twoStepLockouts24h'),
      actionsLast7Days: n(json, 'actionsLast7Days'),
    );
  }

  final int accountsTotal;
  final int students;
  final int professors;
  final int disabled;
  final int mustChangePassword;
  final int invited;
  final int staffWithoutTwoStep;
  final int sessionsTotal;
  final int peopleSignedIn;
  final int mobileSessions;
  final int webSessions;
  final int startedLast24h;
  final int twoStepLockouts24h;
  final int actionsLast7Days;
}

class ItHistoryEntry {
  const ItHistoryEntry({
    required this.id,
    required this.label,
    required this.at,
    required this.bySelf,
    this.actorName,
    this.reason,
  });

  factory ItHistoryEntry.fromJson(Map<String, dynamic> json) => ItHistoryEntry(
    id: '${json['id']}',
    label: '${json['label'] ?? json['action'] ?? ''}',
    at: '${json['at'] ?? ''}',
    bySelf: json['bySelf'] == true,
    actorName: json['actorName'] as String?,
    reason: json['reason'] as String?,
  );

  final String id;
  final String label;
  final String at;
  final bool bySelf;
  final String? actorName;
  final String? reason;
}

/// One account with its signed-in devices and recent history.
class ItAccountDetail {
  const ItAccountDetail({
    required this.account,
    required this.sessions,
    required this.history,
  });

  factory ItAccountDetail.fromJson(Map<String, dynamic> json) =>
      ItAccountDetail(
        account: ItAccount.fromJson(asMap(json['account'])),
        sessions: asList(
          json['sessions'],
        ).map((item) => ItSession.fromJson(asMap(item))).toList(),
        history: asList(
          json['history'],
        ).map((item) => ItHistoryEntry.fromJson(asMap(item))).toList(),
      );

  final ItAccount account;
  final List<ItSession> sessions;
  final List<ItHistoryEntry> history;
}

/// One change made from the IT console.
class ItActivityEntry {
  const ItActivityEntry({
    required this.id,
    required this.kind,
    required this.at,
    this.actorName,
    this.targetId,
    this.targetName,
    this.targetRole,
    this.reason,
    this.sessionsEnded,
  });

  factory ItActivityEntry.fromJson(Map<String, dynamic> json) =>
      ItActivityEntry(
        id: '${json['id']}',
        kind: '${json['kind'] ?? ''}',
        at: '${json['at'] ?? ''}',
        actorName: json['actorName'] as String?,
        targetId: json['targetId'] as String?,
        targetName: json['targetName'] as String?,
        targetRole: json['targetRole'] as String?,
        reason: json['reason'] as String?,
        sessionsEnded: (json['sessionsEnded'] as num?)?.toInt(),
      );

  final String id;

  /// `disabled`, `enabled`, `signed_out`, `password_reset` or `session_ended`.
  final String kind;
  final String at;
  final String? actorName;
  final String? targetId;
  final String? targetName;
  final String? targetRole;
  final String? reason;
  final int? sessionsEnded;
}

class ItPage<T> {
  const ItPage(this.items, this.total);
  final List<T> items;
  final int total;
}

class SystemAlertView {
  const SystemAlertView({
    required this.check,
    required this.down,
    required this.message,
    required this.startedAt,
    this.endedAt,
  });

  factory SystemAlertView.fromJson(Map<String, dynamic> json) =>
      SystemAlertView(
        check: '${json['check'] ?? ''}',
        down: json['state'] == 'down',
        message: '${json['message'] ?? ''}',
        startedAt: '${json['startedAt'] ?? ''}',
        endedAt: json['endedAt'] as String?,
      );

  final String check;
  final bool down;
  final String message;
  final String startedAt;
  final String? endedAt;

  String get label => switch (check) {
    'database' => 'Database',
    'redis' => 'Redis (cache and queues)',
    'queue_failures' => 'Background jobs failing',
    'mail_failures' => 'Emails failing',
    'storage' => 'File storage',
    'maintenance_overdue' => 'Maintenance left on',
    _ => check,
  };
}

class ServerInstanceView {
  const ServerInstanceView({
    required this.instanceId,
    required this.hostname,
    required this.lastSeenAt,
    required this.stale,
    required this.databaseReady,
    required this.redisReady,
    required this.uptimeSeconds,
    required this.memoryRssBytes,
    required this.activeSockets,
    this.latencyP95Ms,
  });

  factory ServerInstanceView.fromJson(Map<String, dynamic> json) {
    final snapshot = asMap(json['snapshot']);
    return ServerInstanceView(
      instanceId: '${json['instanceId'] ?? ''}',
      hostname: '${json['hostname'] ?? ''}',
      lastSeenAt: '${json['lastSeenAt'] ?? ''}',
      stale: json['stale'] == true,
      databaseReady: snapshot['databaseReady'] == true,
      redisReady: snapshot['redisReady'] == true,
      uptimeSeconds: (snapshot['uptimeSeconds'] as num?)?.toDouble() ?? 0,
      memoryRssBytes: (snapshot['memoryRssBytes'] as num?)?.toDouble() ?? 0,
      activeSockets: (snapshot['activeSockets'] as num?)?.toInt() ?? 0,
      latencyP95Ms: (snapshot['latencyP95Ms'] as num?)?.toDouble(),
    );
  }

  final String instanceId;
  final String hostname;
  final String lastSeenAt;
  final bool stale;
  final bool databaseReady;
  final bool redisReady;
  final double uptimeSeconds;
  final double memoryRssBytes;
  final int activeSockets;
  final double? latencyP95Ms;
}

class QueueFailureView {
  const QueueFailureView({
    required this.jobName,
    required this.reason,
    required this.attempts,
    this.failedAt,
  });

  final String jobName;
  final String reason;
  final int attempts;
  final String? failedAt;
}

class QueueView {
  const QueueView({
    required this.label,
    required this.available,
    required this.counts,
    required this.failures,
    this.name = '',
    this.failureDetails = const <QueueFailureView>[],
  });

  factory QueueView.fromJson(Map<String, dynamic> json) {
    final details = asList(json['recentFailures'])
        .map((item) => asMap(item))
        .map(
          (item) => QueueFailureView(
            jobName: '${item['jobName'] ?? ''}',
            reason: '${item['reason'] ?? ''}',
            attempts: (item['attempts'] as num?)?.toInt() ?? 0,
            failedAt: item['failedAt'] as String?,
          ),
        )
        .toList();
    return QueueView(
      name: '${json['name'] ?? ''}',
      label: '${json['label'] ?? json['name'] ?? ''}',
      available: json['available'] == true,
      counts: asMap(
        json['counts'],
      ).map((key, value) => MapEntry(key, (value as num?)?.toInt() ?? 0)),
      failures: details
          .map((failure) => '${failure.jobName}: ${failure.reason}')
          .toList(),
      failureDetails: details,
    );
  }

  final String name;
  final String label;
  final bool available;
  final Map<String, int> counts;
  final List<String> failures;
  final List<QueueFailureView> failureDetails;
}

class ItDiagnosticsView {
  const ItDiagnosticsView({
    required this.queues,
    required this.mail,
    required this.storage,
    required this.instances,
    required this.alerts,
  });

  factory ItDiagnosticsView.fromJson(Map<String, dynamic> json) =>
      ItDiagnosticsView(
        queues: asList(
          json['queues'],
        ).map((item) => QueueView.fromJson(asMap(item))).toList(),
        mail: asMap(json['mail']),
        storage: asMap(json['storage']),
        instances: asList(
          json['instances'],
        ).map((item) => ServerInstanceView.fromJson(asMap(item))).toList(),
        alerts: asList(
          json['alerts'],
        ).map((item) => SystemAlertView.fromJson(asMap(item))).toList(),
      );

  final List<QueueView> queues;
  final Map<String, dynamic> mail;
  final Map<String, dynamic> storage;
  final List<ServerInstanceView> instances;
  final List<SystemAlertView> alerts;
}

/// The four account actions; [wire] is the URL segment.
enum ItAccountAction {
  disable('disable', 'Disable account', 'Disable'),
  enable('enable', 'Turn account back on', 'Turn on'),
  signOut('sign-out', 'Sign out everywhere', 'Sign out'),
  resetPassword('reset-password', 'Issue a temporary password', 'Issue');

  const ItAccountAction(this.wire, this.title, this.verb);
  final String wire;
  final String title;
  final String verb;
}

class ItApi extends ApiBase {
  ItApi(super.dio);

  Future<ItPage<ItAccount>> accounts({
    String? q,
    String? role,
    String? status,
    String? signedIn,
    String? twoStep,
    String? setup,
    String? program,
    String? sort,
    int page = 1,
    int pageSize = 20,
  }) async {
    final data = asMap(
      await getJson(
        '/it/accounts',
        query: _query(<String, Object?>{
          'q': q,
          'role': role,
          'status': status,
          'signedIn': signedIn,
          'twoStep': twoStep,
          'setup': setup,
          'program': program,
          'sort': sort,
          'page': page,
          'pageSize': pageSize,
        }),
      ),
    );
    return ItPage<ItAccount>(
      asList(
        data['items'],
      ).map((item) => ItAccount.fromJson(asMap(item))).toList(),
      (data['total'] as num?)?.toInt() ?? 0,
    );
  }

  Future<ItAccountDetail> account(String id) async => ItAccountDetail.fromJson(
    asMap(await getJson('/it/accounts/${Uri.encodeComponent(id)}')),
  );

  Future<ItOverview> overview() async =>
      ItOverview.fromJson(asMap(await getJson('/it/overview')));

  Future<ItPage<ItActivityEntry>> activity({
    String? kind,
    bool mine = false,
    String? from,
    String? to,
    int page = 1,
    int pageSize = 20,
  }) async {
    final data = asMap(
      await getJson(
        '/it/activity',
        query: _query(<String, Object?>{
          'kind': kind,
          'mine': mine ? 'true' : null,
          'from': from,
          'to': to,
          'page': page,
          'pageSize': pageSize,
        }),
      ),
    );
    return ItPage<ItActivityEntry>(
      asList(
        data['items'],
      ).map((item) => ItActivityEntry.fromJson(asMap(item))).toList(),
      (data['total'] as num?)?.toInt() ?? 0,
    );
  }

  /// Leaves out empty filters so the server sees only the ones in use.
  static Map<String, dynamic> _query(Map<String, Object?> raw) =>
      <String, dynamic>{
        for (final entry in raw.entries)
          if (entry.value != null && '${entry.value}'.isNotEmpty)
            entry.key: entry.value,
      };

  /// Returns the temporary password for [ItAccountAction.resetPassword].
  Future<String?> act(String id, ItAccountAction action, String reason) async {
    final data = asMap(
      await postJson(
        '/it/accounts/$id/${action.wire}',
        body: <String, dynamic>{'reason': reason},
      ),
    );
    return data['temporaryPassword'] as String?;
  }

  Future<ItPage<ItSession>> sessions({
    String? q,
    String? role,
    String? device,
    String? since,
    String? activity,
    String? sort,
    int page = 1,
    int pageSize = 20,
  }) async {
    final data = asMap(
      await getJson(
        '/it/sessions',
        query: _query(<String, Object?>{
          'q': q,
          'role': role,
          'device': device,
          'since': since,
          'activity': activity,
          'sort': sort,
          'page': page,
          'pageSize': pageSize,
        }),
      ),
    );
    return ItPage<ItSession>(
      asList(
        data['items'],
      ).map((item) => ItSession.fromJson(asMap(item))).toList(),
      (data['total'] as num?)?.toInt() ?? 0,
    );
  }

  Future<void> endSession(String id, String reason) async {
    await postJson(
      '/it/sessions/$id/end',
      body: <String, dynamic>{'reason': reason},
    );
  }

  Future<ItDiagnosticsView> diagnostics() async =>
      ItDiagnosticsView.fromJson(asMap(await getJson('/it/diagnostics')));
}
