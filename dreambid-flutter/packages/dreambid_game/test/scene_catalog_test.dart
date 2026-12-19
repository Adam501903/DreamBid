import 'dart:convert';
import 'dart:io';

import 'package:dreambid_game/src/scenes/scene_catalog.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('draws every backend topic and item, in catalog order', () {
    final topics = jsonDecode(File('../../../dreambid-backend/docs/fixtures/topics.json').readAsStringSync())
        as List<Object?>;
    expect(topicScenes.keys.toList(), [for (final topic in topics) (topic as Map)['id']]);
    for (final topic in topics.cast<Map<String, Object?>>()) {
      final ids = [for (final item in topic['items'] as List<Object?>) (item as Map)['id']];
      expect(topicScenes[topic['id']]!.items.keys.toList(), ids, reason: '${topic['id']}');
      expect(ids.length, itemSlots.length);
    }
  });
}
