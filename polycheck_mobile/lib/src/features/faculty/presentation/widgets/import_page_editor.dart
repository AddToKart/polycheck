import 'package:flutter/material.dart';

import '../../../../core/polycheck_core.dart';
import '../../data/import_page_image.dart';

/// Full-screen cover-and-crop editor. A screen of its own, so dragging never
/// fights with page scrolling. Returns the edits, or null when cancelled.
class ImportPageEditorScreen extends StatefulWidget {
  const ImportPageEditorScreen({
    super.key,
    required this.source,
    required this.initial,
  });

  final ImportPageSource source;
  final ImportPageEdits initial;

  @override
  State<ImportPageEditorScreen> createState() => _ImportPageEditorScreenState();
}

class _ImportPageEditorScreenState extends State<ImportPageEditorScreen> {
  late ImportPageEdits _edits = widget.initial;
  bool _cropping = false;
  Offset? _from;
  Offset? _to;

  ImportBox? _dragged(Size size) {
    final from = _from;
    final to = _to;
    if (from == null || to == null) return null;
    return importBoxFromDrag(
      (x: from.dx / size.width, y: from.dy / size.height),
      (x: to.dx / size.width, y: to.dy / size.height),
    );
  }

  Widget _box(ImportBox box, Size size, {required BoxDecoration decoration}) =>
      Positioned(
        left: box.x * size.width,
        top: box.y * size.height,
        width: box.width * size.width,
        height: box.height * size.height,
        child: IgnorePointer(child: DecoratedBox(decoration: decoration)),
      );

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final sideways = _edits.quarterTurns.isOdd;
    final ratio = sideways
        ? widget.source.height / widget.source.width
        : widget.source.width / widget.source.height;
    final cropOutline = BoxDecoration(
      border: Border.all(color: BrandColors.brandGold, width: 3),
    );

    return Scaffold(
      backgroundColor: tokens.campus,
      appBar: const CampusHeader(title: 'Cover and crop'),
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(
                _cropping
                    ? 'Drag around the table. Everything outside the gold line is cut off before sending.'
                    : 'Drag over signatures, grades and anything attendance does not need. Covered areas are blacked out before sending.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
            Expanded(
              child: Padding(
                // Clear of the screen edges, where a swipe means Back. A drag
                // that leaves the picture still reaches its edge.
                padding: const EdgeInsets.symmetric(horizontal: 36),
                child: Center(
                  child: AspectRatio(
                    aspectRatio: ratio,
                    child: LayoutBuilder(
                      builder: (context, constraints) {
                        final size = constraints.biggest;
                        final pending = _dragged(size);
                        return GestureDetector(
                          key: const ValueKey<String>('import-editor-surface'),
                          behavior: HitTestBehavior.opaque,
                          onPanDown: (details) => setState(() {
                            _from = details.localPosition;
                            _to = details.localPosition;
                          }),
                          onPanUpdate: (details) =>
                              setState(() => _to = details.localPosition),
                          onPanEnd: (_) => setState(() {
                            final box = _dragged(size);
                            if (box != null) {
                              _edits = _cropping
                                  ? _edits.cropped(box)
                                  : _edits.covering(box);
                            }
                            _from = null;
                            _to = null;
                          }),
                          onPanCancel: () => setState(() {
                            _from = null;
                            _to = null;
                          }),
                          child: Stack(
                            fit: StackFit.expand,
                            children: <Widget>[
                              RotatedBox(
                                quarterTurns: _edits.quarterTurns,
                                child: Image.memory(
                                  widget.source.bytes,
                                  fit: BoxFit.fill,
                                  gaplessPlayback: true,
                                ),
                              ),
                              for (final cover in _edits.covers)
                                _box(
                                  cover,
                                  size,
                                  decoration: const BoxDecoration(
                                    color: Colors.black,
                                  ),
                                ),
                              if (_edits.crop != null)
                                _box(
                                  _edits.crop!,
                                  size,
                                  decoration: cropOutline,
                                ),
                              if (pending != null)
                                _box(
                                  pending,
                                  size,
                                  decoration: _cropping
                                      ? cropOutline
                                      : const BoxDecoration(
                                          color: Colors.black87,
                                        ),
                                ),
                            ],
                          ),
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    alignment: WrapAlignment.center,
                    children: <Widget>[
                      ChoiceChip(
                        label: const Text('Cover'),
                        selected: !_cropping,
                        onSelected: (_) => setState(() => _cropping = false),
                      ),
                      ChoiceChip(
                        label: const Text('Crop'),
                        selected: _cropping,
                        onSelected: (_) => setState(() => _cropping = true),
                      ),
                      OutlinedButton.icon(
                        onPressed: () =>
                            setState(() => _edits = _edits.turned()),
                        icon: const Icon(Icons.rotate_right, size: 16),
                        label: const Text('Turn'),
                      ),
                      OutlinedButton.icon(
                        onPressed: _edits.hasBoxes
                            ? () => setState(() => _edits = _edits.undone())
                            : null,
                        icon: const Icon(Icons.undo, size: 16),
                        label: const Text('Undo'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  CampusButton(
                    label: 'Done',
                    icon: Icons.check,
                    onPressed: () => Navigator.of(context).pop(_edits),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
