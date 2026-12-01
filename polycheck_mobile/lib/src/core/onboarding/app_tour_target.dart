import 'package:flutter/material.dart';

final Map<String, Set<BuildContext>> _targets = {};

BuildContext? appTourTargetContext(String id) {
  final candidates = _targets[id];
  if (candidates == null) return null;
  for (final context in candidates.toList().reversed) {
    if (context.mounted && ModalRoute.isCurrentOf(context) != false) {
      return context;
    }
  }
  return null;
}

class AppTourTarget extends StatefulWidget {
  const AppTourTarget({super.key, required this.id, required this.child});

  final String id;
  final Widget child;

  @override
  State<AppTourTarget> createState() => _AppTourTargetState();
}

class _AppTourTargetState extends State<AppTourTarget> {
  @override
  void activate() {
    super.activate();
    _register();
  }

  @override
  void initState() {
    super.initState();
    _register();
  }

  void _register() => (_targets[widget.id] ??= {}).add(context);

  void _remove(String id) {
    _targets[id]?.remove(context);
    if (_targets[id]?.isEmpty == true) _targets.remove(id);
  }

  @override
  void didUpdateWidget(AppTourTarget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.id == widget.id) return;
    _remove(oldWidget.id);
    _register();
  }

  @override
  void deactivate() {
    _remove(widget.id);
    super.deactivate();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
