import 'package:flutter/painting.dart';

/// Presentation for each of the 20 topics. Item IDs and their order match the backend catalog (docs/fixtures/topics.json,
/// checked by test/scene_catalog_test.dart): the item at index i is drawn in [itemSlots] i.
class TopicScene {
  const TopicScene({
    required this.sky,
    required this.ground,
    required this.base,
    required this.items,
  });

  /// Top and bottom of the background gradient.
  final List<Color> sky;
  final Color ground;

  /// The average starting version both players begin with.
  final String base;

  /// Item ID → emoji, in catalog order: 6 good items, then 2 bad ones.
  final Map<String, String> items;

  /// Sky decoration: moon and stars at night, sun and cloud by day.
  bool get night => sky.first.computeLuminance() < 0.05;
}

/// Where each item layer sits on the scene, as (x, y) fractions of the scene's size.
/// Slots 0–5 surround the base; 6–7 (the bad items) sit near it, where they spoil the view.
const List<Offset> itemSlots = [
  Offset(0.16, 0.30),
  Offset(0.84, 0.30),
  Offset(0.12, 0.70),
  Offset(0.88, 0.70),
  Offset(0.32, 0.88),
  Offset(0.68, 0.88),
  Offset(0.34, 0.20),
  Offset(0.66, 0.20),
];

const Offset baseSlot = Offset(0.5, 0.56);

const _day = [Color(0xFF7CC6F2), Color(0xFFCDEBFA)];
const _sunset = [Color(0xFFF59E6C), Color(0xFFFCD9A8)];
const _night = [Color(0xFF0B1030), Color(0xFF2B2E63)];
const _party = [Color(0xFF6D28D9), Color(0xFFDB2777)];

const Map<String, TopicScene> topicScenes = {
  'house': TopicScene(sky: _day, ground: Color(0xFF6CB85A), base: '🏠', items: {
    'pool': '🏊',
    'stadium': '🏟️',
    'helipad': '🚁',
    'zoo': '🦒',
    'coaster': '🎢',
    'observatory': '🔭',
    'landfill': '🗑️',
    'ghost': '👻',
  }),
  'car': TopicScene(sky: _sunset, ground: Color(0xFF6B7280), base: '🚗', items: {
    'rocket': '🚀',
    'wings': '✈️',
    'autopilot': '🤖',
    'disco': '🪩',
    'fridge': '🧃',
    'gold': '🪙',
    'snail': '🐌',
    'skunk': '🦨',
  }),
  'island': TopicScene(sky: _day, ground: Color(0xFF38BDF8), base: '🏝️', items: {
    'volcano': '🌋',
    'treasure': '💎',
    'dolphins': '🐬',
    'yacht': '🛥️',
    'airstrip': '✈️',
    'bar': '🍹',
    'sharks': '🦈',
    'tornado': '🌪️',
  }),
  'party': TopicScene(sky: _party, ground: Color(0xFF3B0764), base: '🎂', items: {
    'dj': '🎧',
    'fireworks': '🎆',
    'celebrity': '🌟',
    'chocolate': '🍫',
    'llama': '🦙',
    'castle': '🏰',
    'police': '🚓',
    'rain': '⛈️',
  }),
  'school': TopicScene(sky: _day, ground: Color(0xFFA3A35A), base: '🏫', items: {
    'arcade': '🎮',
    'pizza': '🍕',
    'slide': '🛝',
    'pets': '🐶',
    'court': '🏀',
    'concert': '🎤',
    'exams': '📝',
    'principal': '👹',
  }),
  'trip': TopicScene(sky: _sunset, ground: Color(0xFFE9C46A), base: '🏨', items: {
    'mountain': '🏔️',
    'themepark': '🎡',
    'chef': '🍣',
    'cruise': '🛳️',
    'safari': '🐘',
    'spa': '♨️',
    'mosquito': '🦟',
    'lostbag': '🧳',
  }),
  'restaurant': TopicScene(sky: _sunset, ground: Color(0xFF8B5E3C), base: '🍽️', items: {
    'starchef': '👨‍🍳',
    'lobster': '🦞',
    'violin': '🎻',
    'dessert': '🍰',
    'rooftop': '🌃',
    'icecream': '🍦',
    'cockroach': '🪳',
    'review': '👎',
  }),
  'spaceship': TopicScene(sky: _night, ground: Color(0xFF1E1B4B), base: '🛸', items: {
    'warp': '🌀',
    'alienchef': '👽',
    'robots': '🤖',
    'planet': '🪐',
    'satellite': '🛰️',
    'lounge': '🌠',
    'asteroid': '☄️',
    'blackhole': '🕳️',
  }),
  'team': TopicScene(sky: _day, ground: Color(0xFF2F9E44), base: '🥅', items: {
    'striker': '⚽',
    'keeper': '🧤',
    'trophy': '🏆',
    'fans': '📣',
    'coach': '📋',
    'bus': '🚌',
    'redcard': '🟥',
    'injury': '🤕',
  }),
  'phone': TopicScene(sky: _night, ground: Color(0xFF334155), base: '📱', items: {
    'battery': '🔋',
    'camera': '📸',
    'shield': '🛡️',
    'console': '🎮',
    'satlink': '📡',
    'assistant': '🧠',
    'virus': '🦠',
    'overheat': '🔥',
  }),
  'castle': TopicScene(sky: _sunset, ground: Color(0xFF4D7C0F), base: '🏰', items: {
    'dragon': '🐉',
    'unicorns': '🦄',
    'throne': '👑',
    'knights': '🛡️',
    'library': '📚',
    'moat': '🌊',
    'troll': '🧌',
    'bats': '🦇',
  }),
  'garden': TopicScene(sky: _day, ground: Color(0xFF65A30D), base: '🌳', items: {
    'fountain': '⛲',
    'treehouse': '🌲',
    'sunflowers': '🌻',
    'blossoms': '🌸',
    'strawberries': '🍓',
    'butterflies': '🦋',
    'wasps': '🐝',
    'caterpillars': '🐛',
  }),
  'city': TopicScene(sky: _night, ground: Color(0xFF334155), base: '🏙️', items: {
    'bridge': '🌉',
    'metro': '🚇',
    'statue': '🗽',
    'theatre': '🎭',
    'mall': '🛍️',
    'bikes': '🚲',
    'roadworks': '🚧',
    'smog': '🌫️',
  }),
  'pizza': TopicScene(sky: _sunset, ground: Color(0xFF92400E), base: '🍕', items: {
    'bacon': '🥓',
    'cheese': '🧀',
    'chicken': '🍗',
    'peppers': '🌶️',
    'mushrooms': '🍄',
    'garlic': '🧄',
    'anchovies': '🐟',
    'pineapple': '🍍',
  }),
  'pet': TopicScene(sky: _day, ground: Color(0xFF6CB85A), base: '🐕', items: {
    'talks': '🗣️',
    'strong': '🏋️',
    'rainbow': '🌈',
    'magic': '🎩',
    'walks': '🦮',
    'fetch': '🎾',
    'accidents': '💩',
    'shoes': '👞',
  }),
  'hero': TopicScene(sky: _party, ground: Color(0xFF1E3A8A), base: '🦸', items: {
    'flight': '🦅',
    'lightning': '⚡',
    'armor': '💎',
    'mind': '🧠',
    'time': '⏳',
    'arm': '🦾',
    'nemesis': '🦹',
    'weakness': '🧀',
  }),
  'bedroom': TopicScene(sky: _night, ground: Color(0xFF4C1D95), base: '🛏️', items: {
    'stars': '🌌',
    'gaming': '🎮',
    'tv': '📺',
    'aquarium': '🐠',
    'snacks': '🍿',
    'teddy': '🧸',
    'neighbours': '🔊',
    'spider': '🕷️',
  }),
  'concert': TopicScene(sky: _party, ground: Color(0xFF111827), base: '🎤', items: {
    'superstar': '👑',
    'guitar': '🎸',
    'lasers': '💡',
    'brass': '🎺',
    'drums': '🥁',
    'piano': '🎹',
    'downpour': '🌧️',
    'feedback': '📢',
  }),
  'pirate': TopicScene(sky: _day, ground: Color(0xFF0EA5E9), base: '⛵', items: {
    'chest': '💰',
    'map': '🗺️',
    'kraken': '🐙',
    'anchor': '⚓',
    'parrot': '🦜',
    'flag': '🏴‍☠️',
    'wave': '🌊',
    'rats': '🐀',
  }),
  'farm': TopicScene(sky: _day, ground: Color(0xFF84CC16), base: '🌾', items: {
    'tractor': '🚜',
    'horses': '🐎',
    'cornmaze': '🌽',
    'orchard': '🍎',
    'cows': '🐄',
    'sheep': '🐑',
    'fox': '🦊',
    'locusts': '🦗',
  }),
};

/// Emoji for an item, with a neutral fallback so an unknown ID from a newer server still renders.
String itemEmoji(String topicId, String itemId) => topicScenes[topicId]?.items[itemId] ?? '🎁';
