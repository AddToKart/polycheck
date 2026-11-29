import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../core/polycheck_core.dart';
import '../../domain/admin_settings.dart';

/// The key for a separate sheet-reading provider. It is sealed on the server
/// and never shown again.
class VisionKeyBlock extends ConsumerStatefulWidget {
  const VisionKeyBlock({super.key, required this.enabled});

  final bool enabled;

  @override
  ConsumerState<VisionKeyBlock> createState() => _VisionKeyBlockState();
}

class _VisionKeyBlockState extends ConsumerState<VisionKeyBlock> {
  final TextEditingController _key = TextEditingController();
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _key.dispose();
    super.dispose();
  }

  Future<void> _store(String value, String done) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref
          .read(settingsApiProvider)
          .setSetting('ai_vision_api_key', value);
      if (!mounted) return;
      _key.clear();
      CampusToast.showIn(context, done, tone: CampusToastTone.success);
    } on ApiRequestError catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _save() {
    final value = _key.text.trim();
    final error = value.isEmpty
        ? 'Enter a key or use Clear.'
        : validateAiApiKey(value);
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    _store(value, 'Sheet reading key sealed on the server.');
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final enabled = widget.enabled && !_busy;
    return Padding(
      padding: const EdgeInsets.only(top: 12),
      child: CampusCard(
        color: tokens.campus,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Sheet reading API key',
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: 6),
            Text(
              'Only needed with a separate sheet reading base URL. The assistant\'s key is never sent to another provider.',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.muted),
            ),
            const SizedBox(height: 10),
            CampusTextField(
              key: const ValueKey<String>('vision-api-key'),
              controller: _key,
              label: 'New sheet reading key',
              hint: 'Never displayed after saving',
              obscure: true,
              errorText: _error,
              enabled: enabled,
            ),
            const SizedBox(height: 8),
            Row(
              children: <Widget>[
                Expanded(
                  child: CampusButton(
                    label: 'Save key',
                    icon: Icons.lock_outline,
                    loading: _busy,
                    onPressed: enabled ? _save : null,
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: CampusButton(
                    label: 'Clear',
                    icon: Icons.delete_outline,
                    variant: CampusButtonVariant.outline,
                    onPressed: enabled
                        ? () => _store('', 'Sheet reading key cleared.')
                        : null,
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
