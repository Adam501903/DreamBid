/**
 * Protocol fixtures (guide §7): real snapshots built by the rules engine with a fixed random source and clock,
 * stored in docs/fixtures/. The Flutter package decodes every one in its tests and checks that its scene catalog
 * draws every item of topics.json. Regenerate after a protocol change with: UPDATE_FIXTURES=1 npm test
 */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { castVote, createGame, expireTurn, forfeit, passLot, placeBid, projectFor, RandomSource } from '../src/domain/dreambid';
import { TOPICS } from '../src/domain/topics';

const DIR = join(__dirname, '..', 'docs', 'fixtures');
const T = 1_797_120_000_000;
const alice = 'firebase-uid-alice';
const bob = 'firebase-uid-bob';
const zero: RandomSource = { int: () => 0 };

function newGame(spectators: { id: string; name: string }[] = []) {
  return createGame({
    gameId: 'opaque-backend-instance-id',
    matchId: 123,
    players: [{ id: alice, name: 'Alice' }, { id: bob, name: 'Bob' }],
    spectators,
    topicId: 'house',
    now: T,
    random: zero,
  });
}

function build(): Record<string, unknown> {
  const fixtures: Record<string, unknown> = {};
  const game = newGame([{ id: 'spectator-carol', name: 'Carol' }]);
  fixtures['01-bidding'] = projectFor(game, alice, T);
  placeBid(game, alice, 3, T + 1_000);
  fixtures['02-raise-turn'] = projectFor(game, bob, T + 1_000);
  placeBid(game, bob, 5, T + 2_000);
  passLot(game, alice, T + 3_000);
  fixtures['03-reveal'] = projectFor(game, alice, T + 3_000);
  // join-game / reconnect-game ack: the snapshot plus who is currently offline.
  fixtures['04-reconnect-ack'] = { ...projectFor(game, bob, T + 4_000), offlinePlayerIds: [alice] };
  let now = T + 3_000;
  let autoShown = false;
  while (game.phase !== 'VOTING') {
    if (game.phase === 'BIDDING') {
      // Openers must bid 1 DT; then the other player passes.
      if (game.lots[game.currentLot].bids.length === 0) placeBid(game, game.turnId!, 1, now);
      else passLot(game, game.turnId!, now);
    }
    else {
      now = game.deadlineMs!;
      expireTurn(game, now);
      if (!autoShown && game.lots[game.currentLot]?.auto) {
        fixtures['05-auto-handout'] = projectFor(game, alice, now);
        autoShown = true;
      }
    }
  }
  fixtures['06-voting-spectator'] = projectFor(game, 'spectator-carol', now);
  castVote(game, 'spectator-carol', alice, now + 1_000);
  fixtures['07-complete'] = projectFor(game, bob, now + 1_000);

  const left = newGame();
  forfeit(left, alice, T + 5_000);
  fixtures['08-forfeit'] = projectFor(left, bob, T + 5_000);
  fixtures['09-error-ack'] = { success: false, code: 'STALE_REVISION', message: 'Stale game revision', actionId: '1797120000000_42' };
  fixtures['topics'] = TOPICS;
  return fixtures;
}

describe('protocol fixtures', () => {
  it('match what the server produces', () => {
    const fixtures = build();
    assert.ok(fixtures['05-auto-handout'], 'the fixture game reaches an automatic hand-out');
    if (process.env.UPDATE_FIXTURES === '1') mkdirSync(DIR, { recursive: true });
    for (const [name, value] of Object.entries(fixtures)) {
      const file = join(DIR, `${name}.json`);
      const text = `${JSON.stringify(value, null, 2)}\n`;
      if (process.env.UPDATE_FIXTURES === '1') writeFileSync(file, text);
      assert.equal(readFileSync(file, 'utf8'), text, `${name}.json is stale: run UPDATE_FIXTURES=1 npm test`);
    }
  });
});
