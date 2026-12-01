import 'package:flutter/material.dart';

import '../theme/brand_theme.dart';
import 'lively.dart';

/// Maroon app bar: title, optional subtitle, actions, optional tab bar. Like the website's page
/// banner, it carries the nested-square motif and closes with a gold rule.
///
/// Text colors come from the app-bar theme so light/dark stay consistent.
class CampusHeader extends StatelessWidget implements PreferredSizeWidget {
  const CampusHeader({
    super.key,
    required this.title,
    this.subtitle,
    this.actions,
    this.leading,
    this.bottom,
    this.automaticallyImplyLeading = true,
  });

  final String title;
  final String? subtitle;
  final List<Widget>? actions;
  final Widget? leading;
  final PreferredSizeWidget? bottom;
  final bool automaticallyImplyLeading;

  /// Room for the title, plus a little more when there is a second line.
  double get _toolbarHeight =>
      subtitle != null && subtitle!.isNotEmpty ? 60 : kToolbarHeight;

  // The reserved height must match the toolbar's: any difference shows up as
  // an empty strip under the title.
  @override
  Size get preferredSize =>
      Size.fromHeight(_toolbarHeight + (bottom?.preferredSize.height ?? 0));

  @override
  Widget build(BuildContext context) {
    final textTheme = Theme.of(context).textTheme;
    final appBarTheme = Theme.of(context).appBarTheme;
    final foreground = appBarTheme.foregroundColor ?? Colors.white;

    return AppBar(
      toolbarHeight: _toolbarHeight,
      flexibleSpace: const _HeaderBackdrop(),
      title: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(title),
          if (subtitle != null && subtitle!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 2),
              child: Text(
                subtitle!,
                style: textTheme.bodySmall?.copyWith(
                  color: foreground.withValues(alpha: 0.78),
                ),
              ),
            ),
        ],
      ),
      leading: leading,
      automaticallyImplyLeading: automaticallyImplyLeading,
      actions: actions,
      bottom: bottom,
    );
  }
}

class _HeaderBackdrop extends StatelessWidget {
  const _HeaderBackdrop();

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    return DecoratedBox(
      position: DecorationPosition.foreground,
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: tokens.gold, width: 2)),
      ),
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            colors: [
              tokens.deepMaroon,
              tokens.isDark ? tokens.deepMaroon : tokens.maroon,
            ],
            stops: const [0, 0.7],
          ),
        ),
        child: const ClipRect(
          child: Stack(
            children: [
              Positioned(
                right: -44,
                top: -34,
                child: FinderMark(size: 150, strength: 0.9),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
