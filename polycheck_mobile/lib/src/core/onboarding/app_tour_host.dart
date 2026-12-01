import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../models/user.dart';
import '../providers/session_provider.dart';
import 'app_tour_content.dart';
import 'app_tour_overlay.dart';
import 'app_tour_progress.dart';

class AppTourActivity extends InheritedWidget {
  const AppTourActivity({
    super.key,
    required this.active,
    required super.child,
  });

  final bool active;

  static bool isActive(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AppTourActivity>()?.active ??
      false;

  @override
  bool updateShouldNotify(AppTourActivity oldWidget) =>
      oldWidget.active != active;
}

class AppTourHost extends ConsumerStatefulWidget {
  const AppTourHost({
    super.key,
    required this.child,
    this.location,
    this.blocked = false,
  });

  final Widget child;
  final String? location;
  final bool blocked;

  @override
  ConsumerState<AppTourHost> createState() => _AppTourHostState();
}

class _AppTourHostState extends ConsumerState<AppTourHost> {
  String? _checkedAccount;
  bool _active = false;
  AppTourRole? _role;
  User? _user;

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(
      sessionProvider.select(
        (state) =>
            state.isSignedIn && !state.mustChangePassword ? state.user : null,
      ),
    );
    final role = appTourRoleFor(user);
    ref.listen<int>(appTourReplayProvider, (previous, next) {
      if (next != previous && user != null && role != null && !widget.blocked) {
        _start(user, role);
      }
    });

    final account = user == null || role == null
        ? null
        : '${role.name}:${user.id}';
    if (user == null || _user?.id != user.id || _role != role) _active = false;
    if (user != null &&
        role != null &&
        !_active &&
        !widget.blocked &&
        (widget.location == null || widget.location == appTourHomeFor(role))) {
      if (account != _checkedAccount) {
        _checkedAccount = account;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) unawaited(_considerFirstRun(user, role));
        });
      }
    }

    final showing = _active && role != null && !widget.blocked;
    return Stack(
      fit: StackFit.expand,
      children: [
        AppTourActivity(
          active: showing,
          child: ExcludeSemantics(excluding: showing, child: widget.child),
        ),
        if (showing)
          AppTourOverlay(
            steps: appTourStepsFor(role),
            home: appTourHomeFor(role),
            navigate: (path) {
              final router = GoRouter.maybeOf(context);
              if (router != null && router.state.uri.path != path) {
                router.go(path);
              }
            },
            onExit: _finish,
          ),
      ],
    );
  }

  Future<void> _considerFirstRun(User user, AppTourRole role) async {
    AppTourOutcome? outcome;
    try {
      outcome = await ref
          .read(appTourProgressStoreProvider)
          .read(user.id, role);
    } on Object catch (error, stackTrace) {
      debugPrint(
        'AppTourHost: could not read tour progress; showing it for this '
        'session: $error\n$stackTrace',
      );
    }
    if (outcome != null || !mounted || _active) return;
    if (widget.blocked ||
        (widget.location != null && widget.location != appTourHomeFor(role))) {
      _checkedAccount = null;
      return;
    }
    _start(user, role);
  }

  void _start(User user, AppTourRole role) {
    final session = ref.read(sessionProvider);
    if (!session.isSignedIn ||
        session.mustChangePassword ||
        session.user?.id != user.id ||
        session.user?.role != user.role) {
      return;
    }
    final home = appTourHomeFor(role);
    final router = GoRouter.maybeOf(context);
    if (router != null && router.state.uri.path != home) {
      router.go(home);
    }
    setState(() {
      _checkedAccount = '${role.name}:${user.id}';
      _user = user;
      _role = role;
      _active = true;
    });
  }

  Future<void> _finish(AppTourOutcome outcome) async {
    final user = _user;
    final role = _role;
    setState(() => _active = false);
    if (user != null && role != null) {
      try {
        await ref
            .read(appTourProgressStoreProvider)
            .write(user.id, role, outcome);
      } on Object catch (error, stackTrace) {
        debugPrint(
          'AppTourHost: could not save tour progress: '
          '$error\n$stackTrace',
        );
      }
    }
  }
}
