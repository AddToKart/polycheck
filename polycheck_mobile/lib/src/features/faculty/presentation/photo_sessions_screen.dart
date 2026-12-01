import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import 'widgets/faculty_shell.dart';

/// Chooses which classes go into the photo PDF, one tick per class. A
/// face-to-face class holds its class photos; an online class holds its proof of
/// meeting. Mirrors the web `PhotoSessionsDialog`.
class PhotoSessionsScreen extends ConsumerStatefulWidget {
  const PhotoSessionsScreen({super.key, required this.sectionId});

  final String sectionId;

  @override
  ConsumerState<PhotoSessionsScreen> createState() =>
      _PhotoSessionsScreenState();
}

class _PhotoSessionsScreenState extends ConsumerState<PhotoSessionsScreen> {
  List<PhotoSession>? _sessions;
  String? _loadError;
  String? _error;

  /// Null shows every class; otherwise only online (true) or face to face.
  bool? _online;
  final Set<String> _chosen = <String>{};
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final sessions = await ref
          .read(docsApiProvider)
          .photoSessions(widget.sectionId);
      if (!mounted) return;
      setState(() {
        _sessions = sessions;
        // A photo removed since the last look cannot stay ticked.
        _chosen.retainAll(<String>{
          for (final session in sessions)
            if (session.photoCount > 0) session.sessionId,
        });
      });
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _loadError = error.message);
    }
  }

  Future<void> _addProof(PhotoSession session) async {
    await context.push(
      '/faculty/sessions/${Uri.encodeComponent(session.sessionId)}',
    );
    if (mounted) await _load();
  }

  Future<void> _download(List<PhotoSession> picked) async {
    if (_busy || picked.isEmpty) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final download = await ref
          .read(docsApiProvider)
          .proofPhotos(
            sectionId: widget.sectionId,
            sessionIds: <String>[for (final item in picked) item.sessionId],
          );
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  static String _photos(int count) => '$count photo${count == 1 ? '' : 's'}';

  static String _classes(int count) => '$count class${count == 1 ? '' : 'es'}';

  @override
  Widget build(BuildContext context) {
    final sessions = _sessions;
    return FacultyScaffold(
      title: 'Choose classes',
      subtitle: 'For the photo PDF',
      showDefaultActions: false,
      body: _loadError != null
          ? FacultyError(message: _loadError!, onRetry: _load)
          : sessions == null
          ? const FacultyLoading()
          : _content(context, sessions),
    );
  }

  Widget _content(BuildContext context, List<PhotoSession> sessions) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final small = text.bodySmall?.copyWith(color: tokens.muted);
    final shown = <PhotoSession>[
      for (final session in sessions)
        if (_online == null || session.online == _online) session,
    ];
    final pickable = shown.where((session) => session.photoCount > 0).toList();
    final picked = sessions
        .where((session) => _chosen.contains(session.sessionId))
        .toList();
    final photos = picked.fold<int>(0, (sum, item) => sum + item.photoCount);
    final allShown =
        pickable.isNotEmpty &&
        pickable.every((session) => _chosen.contains(session.sessionId));
    final tooMany = picked.length > photoReportSessionLimit;
    final onlineCount = sessions.where((session) => session.online).length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
          child: Wrap(
            spacing: 8,
            runSpacing: 4,
            children: <Widget>[
              for (final (value, label) in <(bool?, String)>[
                (null, 'All ${sessions.length}'),
                (false, 'Face to face ${sessions.length - onlineCount}'),
                (true, 'Online $onlineCount'),
              ])
                ChoiceChip(
                  key: ValueKey<String>('photo-kind-$value'),
                  label: Text(label),
                  selected: _online == value,
                  onSelected: (_) => setState(() => _online = value),
                  shape: const RoundedRectangleBorder(
                    borderRadius: BorderRadius.zero,
                  ),
                  visualDensity: VisualDensity.compact,
                ),
            ],
          ),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8),
            child: TextButton(
              onPressed: pickable.isEmpty
                  ? null
                  : () => setState(() {
                      for (final session in pickable) {
                        if (allShown) {
                          _chosen.remove(session.sessionId);
                        } else {
                          _chosen.add(session.sessionId);
                        }
                      }
                    }),
              child: Text(allShown ? 'Clear these' : 'Select all with photos'),
            ),
          ),
        ),
        Expanded(
          child: shown.isEmpty
              ? Center(
                  child: Text(
                    sessions.isEmpty
                        ? 'No classes have been held yet.'
                        : 'No class of this type has been held.',
                    style: small,
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                  itemCount: shown.length,
                  separatorBuilder: (_, _) => const SizedBox(height: 8),
                  itemBuilder: (context, index) => _row(context, shown[index]),
                ),
        ),
        DecoratedBox(
          decoration: BoxDecoration(
            color: tokens.surface,
            border: Border(top: BorderSide(color: tokens.borderSubtle)),
          ),
          child: SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  if (_error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: FormProblems(
                        title: 'No PDF made',
                        problems: <String>[_error!],
                      ),
                    ),
                  if (tooMany)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Text(
                        'One PDF holds up to $photoReportSessionLimit classes.',
                        style: small,
                      ),
                    ),
                  CampusButton(
                    key: const ValueKey<String>('photo-sessions-download'),
                    label: picked.isEmpty
                        ? 'Choose at least one class'
                        : 'Download ${_classes(picked.length)} '
                              '(${_photos(photos)})',
                    icon: Icons.picture_as_pdf_outlined,
                    loading: _busy,
                    onPressed: picked.isEmpty || tooMany || _busy
                        ? null
                        : () => _download(picked),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _row(BuildContext context, PhotoSession session) {
    final tokens = BrandTheme.of(context);
    final text = Theme.of(context).textTheme;
    final empty = session.photoCount == 0;
    final room = session.room?.trim() ?? '';
    final ticked = _chosen.contains(session.sessionId);
    void toggle() => setState(() {
      if (!_chosen.remove(session.sessionId)) _chosen.add(session.sessionId);
    });
    return CampusCard(
      key: ValueKey<String>('photo-session-${session.sessionId}'),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Checkbox(
            value: ticked,
            semanticLabel:
                'Include ${formatDisplayDate(session.date)} '
                '${formatTimeRange(session.startTime, session.endTime)}',
            onChanged: empty ? null : (_) => toggle(),
          ),
          const SizedBox(width: 4),
          DateTile(session.date),
          const SizedBox(width: 10),
          Expanded(
            child: InkWell(
              onTap: empty ? null : toggle,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    formatTimeRange(session.startTime, session.endTime),
                    style: text.bodyMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Text(
                    session.online
                        ? 'Online · ${session.platform ?? 'No platform yet'}'
                        : 'Face to face${room.isEmpty ? '' : ' · $room'}',
                    style: text.bodySmall?.copyWith(color: tokens.muted),
                  ),
                  if (empty)
                    TextButton(
                      key: ValueKey<String>('photo-add-${session.sessionId}'),
                      style: TextButton.styleFrom(
                        padding: EdgeInsets.zero,
                        alignment: Alignment.centerLeft,
                      ),
                      onPressed: () => _addProof(session),
                      child: Text(session.online ? 'Add proof' : 'Add a photo'),
                    )
                  else
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: Text(
                        _photos(session.photoCount),
                        style: text.labelMedium?.copyWith(
                          color: tokens.isDark ? tokens.gold : tokens.maroon,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
