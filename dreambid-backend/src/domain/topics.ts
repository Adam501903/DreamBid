export type ItemKind = 'good' | 'bad';

export interface ItemDef {
  readonly id: string;
  readonly name: string;
  readonly kind: ItemKind;
  /** Added to the owner's final score; bad items are negative. */
  readonly points: number;
}

export interface TopicDef {
  readonly id: string;
  readonly name: string;
  /** The average starting version both players begin with. */
  readonly base: string;
  /** Exactly 6 good and 2 bad items. The Flutter scene catalog draws one layer per item ID. */
  readonly items: readonly ItemDef[];
}

const good = (id: string, name: string, points: number): ItemDef => ({ id, name, kind: 'good', points });
const bad = (id: string, name: string, points: number): ItemDef => ({ id, name, kind: 'bad', points });

export const TOPICS: readonly TopicDef[] = [
  {
    id: 'house', name: 'Dream house', base: 'An average house',
    items: [
      good('pool', 'Large swimming pool', 8), good('stadium', 'Football stadium in the backyard', 10),
      good('helipad', 'Rooftop helipad', 7), good('zoo', 'Private zoo', 6),
      good('coaster', 'Rollercoaster', 9), good('observatory', 'Observatory', 5),
      bad('landfill', 'Landfill next door', -7), bad('ghost', 'Haunted attic', -6),
    ],
  },
  {
    id: 'car', name: 'Dream car', base: 'An average family car',
    items: [
      good('rocket', 'Rocket boosters', 10), good('wings', 'Fold-out wings', 9),
      good('autopilot', 'Robot chauffeur', 7), good('disco', 'Disco lights', 4),
      good('fridge', 'Mini fridge', 5), good('gold', 'Gold paint job', 8),
      bad('snail', 'Snail-speed engine', -7), bad('skunk', 'Permanent skunk smell', -6),
    ],
  },
  {
    id: 'island', name: 'Dream island', base: 'A small sandy island',
    items: [
      good('volcano', 'Volcano hot spa', 8), good('treasure', 'Buried treasure', 10),
      good('dolphins', 'Friendly dolphins', 6), good('yacht', 'Super yacht', 9),
      good('airstrip', 'Private airstrip', 7), good('bar', 'Beach smoothie bar', 5),
      bad('sharks', 'Shark-filled lagoon', -7), bad('tornado', 'Tornado season', -6),
    ],
  },
  {
    id: 'party', name: 'Dream party', base: 'A plain birthday cake',
    items: [
      good('dj', 'World-famous DJ', 9), good('fireworks', 'Fireworks show', 8),
      good('celebrity', 'Celebrity guest', 10), good('chocolate', 'Chocolate fountain', 6),
      good('llama', 'Llama petting zoo', 5), good('castle', 'Bouncy castle', 7),
      bad('police', 'Police noise complaint', -7), bad('rain', 'Thunderstorm', -6),
    ],
  },
  {
    id: 'school', name: 'Dream school', base: 'An ordinary school',
    items: [
      good('arcade', 'Video game room', 9), good('pizza', 'Free pizza every day', 8),
      good('slide', 'Giant slide to class', 6), good('pets', 'Class puppies', 7),
      good('court', 'Basketball court', 5), good('concert', 'Concert hall', 10),
      bad('exams', 'Daily surprise exams', -7), bad('principal', 'Monster principal', -6),
    ],
  },
  {
    id: 'trip', name: 'Dream holiday', base: 'A basic hotel room',
    items: [
      good('mountain', 'Mountain view', 6), good('themepark', 'Theme park pass', 8),
      good('chef', 'Private sushi chef', 7), good('cruise', 'Luxury cruise', 10),
      good('safari', 'Elephant safari', 9), good('spa', 'Hot spring spa', 5),
      bad('mosquito', 'Mosquito swarm', -6), bad('lostbag', 'Lost luggage', -7),
    ],
  },
  {
    id: 'restaurant', name: 'Dream restaurant', base: 'A small corner diner',
    items: [
      good('starchef', 'Star chef', 10), good('lobster', 'Lobster tank', 7),
      good('violin', 'Live violinist', 5), good('dessert', 'Endless dessert bar', 8),
      good('rooftop', 'Rooftop terrace', 9), good('icecream', 'Ice cream machine', 6),
      bad('cockroach', 'Cockroach problem', -7), bad('review', 'One-star review', -6),
    ],
  },
  {
    id: 'spaceship', name: 'Dream spaceship', base: 'A small starter saucer',
    items: [
      good('warp', 'Warp drive', 10), good('alienchef', 'Alien chef', 6),
      good('robots', 'Robot crew', 8), good('planet', 'Ringed-planet tour', 9),
      good('satellite', 'Personal satellite', 5), good('lounge', 'Stargazing lounge', 7),
      bad('asteroid', 'Asteroid hit', -7), bad('blackhole', 'Black hole nearby', -6),
    ],
  },
  {
    id: 'team', name: 'Dream football team', base: 'A local pitch',
    items: [
      good('striker', 'Legendary striker', 10), good('keeper', 'Wall-like goalkeeper', 8),
      good('trophy', 'Trophy cabinet', 7), good('fans', 'Loud ultras', 6),
      good('coach', 'Genius coach', 9), good('bus', 'Luxury team bus', 5),
      bad('redcard', 'Red card scandal', -7), bad('injury', 'Injury crisis', -6),
    ],
  },
  {
    id: 'phone', name: 'Dream phone', base: 'An average smartphone',
    items: [
      good('battery', 'Battery that never dies', 10), good('camera', 'Pro camera', 8),
      good('shield', 'Unbreakable screen', 7), good('console', 'Console gaming mode', 6),
      good('satlink', 'Signal everywhere', 5), good('assistant', 'Genius AI helper', 9),
      bad('virus', 'Nasty virus', -7), bad('overheat', 'Overheats constantly', -6),
    ],
  },
  {
    id: 'castle', name: 'Dream castle', base: 'A small stone castle',
    items: [
      good('dragon', 'Pet dragon', 10), good('unicorns', 'Unicorn stables', 9),
      good('throne', 'Golden throne room', 8), good('knights', 'Loyal knights', 7),
      good('library', 'Magic library', 6), good('moat', 'Crystal moat', 5),
      bad('troll', 'Troll under the bridge', -7), bad('bats', 'Bat-infested tower', -6),
    ],
  },
  {
    id: 'garden', name: 'Dream garden', base: 'A plain lawn',
    items: [
      good('fountain', 'Grand fountain', 10), good('treehouse', 'Treehouse', 9),
      good('sunflowers', 'Sunflower maze', 8), good('blossoms', 'Cherry blossoms', 7),
      good('strawberries', 'Strawberry patch', 6), good('butterflies', 'Butterfly house', 5),
      bad('wasps', 'Wasp nest', -7), bad('caterpillars', 'Caterpillar plague', -6),
    ],
  },
  {
    id: 'city', name: 'Dream city', base: 'A quiet town',
    items: [
      good('bridge', 'Golden bridge', 10), good('metro', 'Super-fast metro', 9),
      good('statue', 'Giant statue', 8), good('theatre', 'Theatre district', 7),
      good('mall', 'Mega mall', 6), good('bikes', 'Bike lanes everywhere', 5),
      bad('roadworks', 'Endless roadworks', -7), bad('smog', 'Smog cloud', -6),
    ],
  },
  {
    id: 'pizza', name: 'Dream pizza', base: 'A plain cheese pizza',
    items: [
      good('bacon', 'Crispy bacon', 10), good('cheese', 'Triple cheese', 9),
      good('chicken', 'Grilled chicken', 8), good('peppers', 'Hot peppers', 7),
      good('mushrooms', 'Mushrooms', 6), good('garlic', 'Garlic crust', 5),
      bad('anchovies', 'Anchovy overload', -7), bad('pineapple', 'Pineapple (controversial)', -6),
    ],
  },
  {
    id: 'pet', name: 'Dream pet', base: 'An ordinary dog',
    items: [
      good('talks', 'Can talk', 10), good('strong', 'Lifts cars', 9),
      good('rainbow', 'Rainbow fur', 8), good('magic', 'Does magic tricks', 7),
      good('walks', 'Walks itself', 6), good('fetch', 'Fetches anything', 5),
      bad('accidents', 'Never house-trained', -7), bad('shoes', 'Chews all your shoes', -6),
    ],
  },
  {
    id: 'hero', name: 'Dream superhero', base: 'A hero in a cape',
    items: [
      good('flight', 'Flight', 10), good('lightning', 'Lightning hands', 9),
      good('armor', 'Indestructible skin', 8), good('mind', 'Mind reading', 7),
      good('time', 'Time freeze', 6), good('arm', 'Robot arm', 5),
      bad('nemesis', 'Arch-nemesis next door', -7), bad('weakness', 'Weakness: cheese', -6),
    ],
  },
  {
    id: 'bedroom', name: 'Dream bedroom', base: 'A simple bed',
    items: [
      good('stars', 'Starry ceiling', 10), good('gaming', 'Gaming setup', 9),
      good('tv', 'Giant TV', 8), good('aquarium', 'Aquarium wall', 7),
      good('snacks', 'Snack wall', 6), good('teddy', 'Giant teddy bear', 5),
      bad('neighbours', 'Noisy neighbours', -7), bad('spider', 'Spider in the corner', -6),
    ],
  },
  {
    id: 'concert', name: 'Dream concert', base: 'A small stage',
    items: [
      good('superstar', 'Pop superstar', 10), good('guitar', 'Guitar legend', 9),
      good('lasers', 'Laser show', 8), good('brass', 'Brass section', 7),
      good('drums', 'Wild drummer', 6), good('piano', 'Grand piano', 5),
      bad('downpour', 'Downpour', -7), bad('feedback', 'Screeching feedback', -6),
    ],
  },
  {
    id: 'pirate', name: 'Dream pirate ship', base: 'A little sailboat',
    items: [
      good('chest', 'Treasure chest', 10), good('map', 'Treasure map', 9),
      good('kraken', 'Friendly kraken', 8), good('anchor', 'Golden anchor', 7),
      good('parrot', 'Talking parrot', 6), good('flag', 'Pirate flag', 5),
      bad('wave', 'Rogue wave', -7), bad('rats', 'Rats in the hold', -6),
    ],
  },
  {
    id: 'farm', name: 'Dream farm', base: 'A plain field',
    items: [
      good('tractor', 'Shiny tractor', 10), good('horses', 'Horses', 9),
      good('cornmaze', 'Corn maze', 8), good('orchard', 'Apple orchard', 7),
      good('cows', 'Happy cows', 6), good('sheep', 'Fluffy sheep', 5),
      bad('fox', 'Fox in the henhouse', -7), bad('locusts', 'Locust swarm', -6),
    ],
  },
];

export const TOPIC_IDS: readonly string[] = TOPICS.map((topic) => topic.id);

export function topicById(id: string): TopicDef {
  const topic = TOPICS.find((candidate) => candidate.id === id);
  if (!topic) throw new Error('UNKNOWN_TOPIC');
  return topic;
}
