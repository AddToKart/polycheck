import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'app_tour_content.dart';

enum AppTourOutcome { completed, skipped }

@visibleForTesting
String appTourStorageKey(String userId, AppTourRole role) =>
    'polycheck-app-tour-v$appTourVersion-${role.name}-$userId';

abstract interface class AppTourProgressStore {
  Future<AppTourOutcome?> read(String userId, AppTourRole role);

  Future<void> write(String userId, AppTourRole role, AppTourOutcome outcome);
}

class SecureAppTourProgressStore implements AppTourProgressStore {
  const SecureAppTourProgressStore([
    this._storage = const FlutterSecureStorage(),
  ]);

  final FlutterSecureStorage _storage;

  @override
  Future<AppTourOutcome?> read(String userId, AppTourRole role) async {
    final stored = await _storage.read(key: appTourStorageKey(userId, role));
    return switch (stored) {
      'completed' => AppTourOutcome.completed,
      'skipped' => AppTourOutcome.skipped,
      _ => null,
    };
  }

  @override
  Future<void> write(String userId, AppTourRole role, AppTourOutcome outcome) =>
      _storage.write(key: appTourStorageKey(userId, role), value: outcome.name);
}

final appTourProgressStoreProvider = Provider<AppTourProgressStore>(
  (ref) => const SecureAppTourProgressStore(),
);

/// Whether the short "What's new" tour was seen, per version and account.
abstract interface class AppWhatsNewStore {
  Future<bool> seen(String userId, AppTourRole role);

  Future<void> markSeen(String userId, AppTourRole role);
}

class SecureAppWhatsNewStore implements AppWhatsNewStore {
  const SecureAppWhatsNewStore([this._storage = const FlutterSecureStorage()]);

  final FlutterSecureStorage _storage;

  String _key(String userId, AppTourRole role) =>
      'polycheck-whats-new-$appWhatsNewVersion-${role.name}-$userId';

  @override
  Future<bool> seen(String userId, AppTourRole role) async =>
      await _storage.read(key: _key(userId, role)) != null;

  @override
  Future<void> markSeen(String userId, AppTourRole role) =>
      _storage.write(key: _key(userId, role), value: 'seen');
}

final appWhatsNewStoreProvider = Provider<AppWhatsNewStore>(
  (ref) => const SecureAppWhatsNewStore(),
);

class AppTourReplayController extends Notifier<int> {
  @override
  int build() => 0;

  void request() => state += 1;
}

final appTourReplayProvider = NotifierProvider<AppTourReplayController, int>(
  AppTourReplayController.new,
);
