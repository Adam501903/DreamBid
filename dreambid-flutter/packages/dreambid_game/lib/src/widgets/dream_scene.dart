// ignore: deprecated_member_use
import 'package:flutter/material.dart';

import '../scenes/scene_catalog.dart';

/// One player's version of the topic: the shared base plus a layer for every item they own.
///
/// Every layer is always in the tree and only switched on or off, so each of the 2^8 combinations is shown
/// instantly; nothing is generated when an item is won.
class DreamScene extends StatelessWidget {
  const DreamScene({
    super.key,
    required this.topicId,
    required this.ownedItemIds,
    this.previewItemId,
    this.reduceMotion = false,
  });

  final String topicId;
  final Set<String> ownedItemIds;

  /// The lot up for auction, drawn faintly where it would go.
  final String? previewItemId;
  final bool reduceMotion;

  @override
  Widget build(BuildContext context) {
    final scene = topicScenes[topicId] ?? topicScenes['house']!;
    final itemIds = scene.items.keys.toList();
    final duration = reduceMotion ? Duration.zero : const Duration(milliseconds: 550);
    return AspectRatio(
      aspectRatio: 4 / 3,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(16),
        child: LayoutBuilder(builder: (context, box) {
          final size = box.biggest;
          final itemSize = size.height * 0.17;
          Widget place(Offset at, double extent, Widget child) => Positioned(
                left: at.dx * size.width - extent / 2,
                top: at.dy * size.height - extent / 2,
                width: extent,
                height: extent,
                child: child,
              );
          return Stack(children: [
            Positioned.fill(
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [scene.sky[0], scene.sky[1], scene.ground, scene.ground],
                    stops: const [0, 0.55, 0.62, 1],
                  ),
                ),
              ),
            ),
            // Static sky decoration.
            place(const Offset(0.07, 0.1), size.height * 0.12, _Emoji(scene.night ? '🌙' : '☀️')),
            place(const Offset(0.5, 0.08), size.height * 0.1, _Emoji(scene.night ? '✨' : '☁️')),
            place(baseSlot, size.height * 0.42, _Emoji(scene.base)),
            for (var index = 0; index < itemIds.length && index < itemSlots.length; index++)
              place(
                itemSlots[index],
                itemSize,
                _Layer(
                  key: ValueKey(itemIds[index]),
                  emoji: scene.items[itemIds[index]]!,
                  bad: index >= 6,
                  owned: ownedItemIds.contains(itemIds[index]),
                  preview: previewItemId == itemIds[index],
                  duration: duration,
                ),
              ),
          ]);
        }),
      ),
    );
  }
}

class _Layer extends StatelessWidget {
  const _Layer({
    super.key,
    required this.emoji,
    required this.bad,
    required this.owned,
    required this.preview,
    required this.duration,
  });

  final String emoji;
  final bool bad;
  final bool owned;
  final bool preview;
  final Duration duration;

  @override
  Widget build(BuildContext context) {
    return AnimatedOpacity(
      duration: duration,
      opacity: owned ? 1 : (preview ? 0.28 : 0),
      child: AnimatedScale(
        duration: duration,
        curve: Curves.elasticOut,
        scale: owned ? 1 : (preview ? 0.8 : 0.2),
        child: DecoratedBox(
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            boxShadow: owned
                ? [
                    BoxShadow(
                      color: bad ? const Color(0xCCDC2626) : const Color(0x88FFF7AE),
                      blurRadius: 14,
                      spreadRadius: 2,
                    ),
                  ]
                : null,
          ),
          child: _Emoji(emoji),
        ),
      ),
    );
  }
}

class _Emoji extends StatelessWidget {
  const _Emoji(this.emoji);

  final String emoji;

  @override
  Widget build(BuildContext context) {
    return FittedBox(
      child: Text(emoji, textScaler: TextScaler.noScaling, style: const TextStyle(fontSize: 64)),
    );
  }
}
