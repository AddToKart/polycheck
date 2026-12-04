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
    this.mfaEnabled = false,
    this.isItCoordinator = false,
    this.lastActiveAt,
  });

  factory ItAccount.fromJson(Map<String, dynamic> json) => ItAccount(
    id: '${json['id']}',
    fullName: '${json['fullName'] ?? ''}',
    role: '${json['role'] ?? ''}',
    isActive: json['isActive'] != false,
    activeSessions: (json['activeSessions'] as num?)?.toInt() ?? 0,
    protected: json['protected'] == true,
    studentId: json['studentId'] as String?,
    email: json['email'] as String?,
    mfaEnabled: json['mfaEnabled'] == true,
    isItCoordinator: json['isItCoordinator'] == true,
    lastActiveAt: json['lastActiveAt'] as String?,
  );

  final String id;
  final String fullName;
  final String role;
  final bool isActive;
  final int activeSessions;

  /// IT may not change this account (super admins, other coordinators, you).
  final bool protected;
  final String? studentId;
  final String? email;
  final bool mfaEnabled;
  final bool isItCoordinator;
  final String? lastActiveAt;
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
    this.studentId,
    this.ipAddress,
    this.userAgent,
  });

  factory ItSession.fromJson(Map<String, dynamic> json) => ItSession(
    id: '${json['id']}',
    userName: '${json['userName'] ?? ''}',
    userRole: '${json['userRole'] ?? ''}',
    deviceKind: '${json['deviceKind'] ?? 'unknown'}',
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
  final String userName;
  final String userRole;

  /// `mobile`, `web` or `unknown`.
  final String deviceKind;
  final String createdAt;
  final String lastActiveAt;
  final String expiresAt;
  final bool current;
  final bool protected;
  final String? studentId;
  final String? ipAddress;
  final String? userAgent;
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

class QueueView {
  const QueueView({
    required this.label,
    required this.available,
    required this.counts,
    required this.failures,
  });

  factory QueueView.fromJson(Map<String, dynamic> json) => QueueView(
    label: '${json['label'] ?? json['name'] ?? ''}',
    available: json['available'] == true,
    counts: asMap(
      json['counts'],
    ).map((key, value) => MapEntry(key, (value as num?)?.toInt() ?? 0)),
    failures: asList(json['recentFailures'])
        .map((item) => asMap(item))
        .map((item) => '${item['jobName'] ?? ''}: ${item['reason'] ?? ''}')
        .toList(),
  );

  final String label;
  final bool available;
  final Map<String, int> counts;
  final List<String> failures;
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
    int page = 1,
  }) async {
    final data = asMap(
      await getJson(
        '/it/accounts',
        query: <String, dynamic>{'q': q, 'role': role, 'page': page},
      ),
    );
    return ItPage<ItAccount>(
      asList(
        data['items'],
      ).map((item) => ItAccount.fromJson(asMap(item))).toList(),
      (data['total'] as num?)?.toInt() ?? 0,
    );
  }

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

  Future<ItPage<ItSession>> sessions({String? q, int page = 1}) async {
    final data = asMap(
      await getJson(
        '/it/sessions',
        query: <String, dynamic>{'q': q, 'page': page},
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
