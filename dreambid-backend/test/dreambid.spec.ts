import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { botMove } from '../src/bots/bot';
import {
  AUTO_MS,
  castVote,
  createGame,
  expireTurn,
  forfeit,
  GameState,
  highBid,
  LOT_COUNT,
  MAX_ITEMS,
  passLot,
  placeBid,
  projectFor,
  RandomSource,
  removeSpectator,
  scoreOf,
  STARTING_MONEY,
} from '../src/domain/dreambid';
import { topicById, TOPICS } from '../src/domain/topics';

const T = 1_000_000;
const A = 'alice';
const B = 'bob';
const zero: RandomSource = { int: () => 0 };

function game(spectators: { id: string; name: string }[] = []): GameState {
  return createGame({ gameId: 'g', matchId: 1, players: [{ id: A, name: 'Alice' }, { id: B, name: 'Bob' }], spectators, topicId: 'house', now: T, random: zero });
}

const kindOf = (state: GameState, lot: number) => topicById(state.topicId).items.find((item) => item.id === state.lots[lot].itemId)!.kind;
function openLotOf(state: GameState, kind: 'good' | 'bad'): void {
  const index = state.lots.findIndex((_, lot) => kindOf(state, lot) === kind);
  [state.lots[0], state.lots[index]] = [state.lots[index], state.lots[0]];
}

/** The player to act moves: an opener with no bid yet must open at 1 DT, anyone else passes. */
function passOrOpen(state: GameState): void {
  const id = state.turnId!;
  const lot = state.lots[state.currentLot];
  const money = state.players.find((player) => player.id === id)!.money;
  if (lot.bids.length === 0 && money >= 1) placeBid(state, id, 1, T);
  else passLot(state, id, T);
}

/** Ends the reveal (or an auto hand-out) on screen. */
function next(state: GameState): void {
  expireTurn(state, state.deadlineMs!);
}

describe('topics', () => {
  it('has 20 topics of 6 good and 2 bad items with unique IDs', () => {
    assert.equal(TOPICS.length, 20);
    assert.equal(new Set(TOPICS.map((topic) => topic.id)).size, 20);
    for (const topic of TOPICS) {
      assert.equal(topic.items.filter((item) => item.kind === 'good' && item.points > 0).length, 6, topic.id);
      assert.equal(topic.items.filter((item) => item.kind === 'bad' && item.points < 0).length, 2, topic.id);
      assert.equal(new Set(topic.items.map((item) => item.id)).size, LOT_COUNT, topic.id);
    }
  });
});

describe('open auction', () => {
  it('players alternate: raise or pass; a good item goes to the standing bid, who pays it', () => {
    const state = game();
    openLotOf(state, 'good');
    assert.equal(state.turnId, A);
    assert.throws(() => placeBid(state, B, 1, T), /NOT_YOUR_TURN/);
    placeBid(state, A, 2, T);
    assert.equal(state.turnId, B);
    assert.throws(() => placeBid(state, B, 2, T), /INVALID_BID/, 'a raise must beat the standing bid');
    placeBid(state, B, 5, T);
    placeBid(state, A, 6, T);
    passLot(state, B, T);
    const lot = state.lots[0];
    assert.equal(state.phase, 'REVEAL');
    assert.equal(lot.ownerId, A);
    assert.equal(lot.price, 6);
    assert.deepEqual(lot.bids.map((bid) => bid.amount ?? 'pass'), [2, 5, 6, 'pass']);
    assert.deepEqual([state.players[0].money, state.players[1].money], [14, 20]);
  });

  it('a bad item: the standing bid pays to dodge it and the passer takes it', () => {
    const state = game();
    openLotOf(state, 'bad');
    placeBid(state, A, 3, T);
    passLot(state, B, T);
    assert.equal(state.lots[0].ownerId, B);
    assert.equal(state.lots[0].payerId, A);
    assert.deepEqual([state.players[0].money, state.players[1].money], [17, 20]);
  });

  it('the opener must bid at least 1 DT; timing out opens at 1 DT for them', () => {
    const state = game();
    assert.throws(() => passLot(state, A, T), /MUST_OPEN/);
    const view = projectFor(state, A, T).self as { canPass: boolean; minBid: number };
    assert.equal(view.canPass, false);
    assert.equal(view.minBid, 1);
    expireTurn(state, state.deadlineMs!);
    assert.deepEqual(state.lots[0].bids, [{ playerId: A, amount: 1 }]);
    assert.equal((projectFor(state, B, T).self as { canPass: boolean }).canPass, true);
  });

  it('an opener with no money left may pass', () => {
    const state = game();
    state.players[0].money = 0;
    passLot(state, A, T);
    assert.equal(state.phase, 'REVEAL');
  });

  it('bids must be whole, within your money; a timeout passes; openers alternate per lot', () => {
    const state = game();
    assert.throws(() => placeBid(state, A, 21, T), /INVALID_BID/);
    assert.throws(() => placeBid(state, A, 1.5, T), /INVALID_BID/);
    assert.throws(() => placeBid(state, A, 0, T), /INVALID_BID/, 'bidding starts at 1 DT');
    assert.throws(() => placeBid(state, 'mallory', 1, T), /NOT_A_PLAYER/);
    placeBid(state, A, 1, T);
    expireTurn(state, state.deadlineMs! - 1);
    assert.equal(state.phase, 'BIDDING');
    expireTurn(state, state.deadlineMs!);
    assert.equal(state.phase, 'REVEAL', 'Bob timed out: he passed');
    next(state);
    assert.equal(state.turnId, B, 'Bob opens lot 2');
  });

  it(`once a player has ${MAX_ITEMS} items, the rest go to the other player one at a time`, () => {
    const state = game();
    while (state.players[0].items.length < MAX_ITEMS) {
      // Alice gets every lot: she outbids Bob on upgrades, and lets Bob outbid her on disasters.
      const good = kindOf(state, state.currentLot) === 'good';
      while (state.phase === 'BIDDING') {
        const id = state.turnId!;
        const wantsToStand = good === (id === A);
        const lot = state.lots[state.currentLot];
        if (wantsToStand || lot.bids.length === 0) placeBid(state, id, (highBid(lot)?.amount ?? 0) + 1, T);
        else passLot(state, id, T);
      }
      next(state);
    }
    const handedOut: string[] = [];
    while (state.phase === 'REVEAL') {
      const shownAt = state.deadlineMs!;
      assert.equal(state.lots[state.currentLot].auto, true);
      handedOut.push(state.lots[state.currentLot].itemId);
      next(state);
      if (state.phase === 'REVEAL') assert.equal(state.deadlineMs! - shownAt, AUTO_MS, 'each hand-out gets its own moment');
    }
    assert.equal(handedOut.length, LOT_COUNT - MAX_ITEMS);
    assert.equal(state.phase, 'COMPLETE');
    assert.equal(state.players[1].items.length, LOT_COUNT - MAX_ITEMS);
  });
});

describe('visibility', () => {
  it('never shows upcoming lots, item points or scores until the end', () => {
    const state = game();
    const view = projectFor(state, A, T);
    assert.equal(view.lots.length, 1);
    assert.equal(view.lots[0].points, undefined);
    assert.equal(view.players[0].score, undefined);
    for (const item of state.lots.slice(1)) assert.ok(!JSON.stringify(view).includes(`"${item.itemId}"`), `${item.itemId} leaked`);
    forfeit(state, B, T);
    const end = projectFor(state, A, T);
    assert.equal(end.lots.length, LOT_COUNT);
    assert.equal(typeof end.lots[0].points, 'number');
    assert.equal(end.players[0].score, 0, 'money is not part of the score');
  });
});

describe('voting', () => {
  const spectators = [{ id: 's1', name: 'S1' }, { id: 's2', name: 'S2' }, { id: 's3', name: 'S3' }];
  function toVoting(): GameState {
    const state = game(spectators);
    while (state.phase !== 'VOTING') {
      if (state.phase === 'BIDDING') passOrOpen(state);
      else next(state);
    }
    return state;
  }

  it('money left over never decides the winner', () => {
    const state = toVoting();
    const [a, b] = state.players;
    const items = topicById(state.topicId).items;
    a.items = items.filter((item) => item.kind === 'good').slice(0, 4).map((item) => item.id);
    b.items = items.map((item) => item.id).filter((id) => !a.items.includes(id));
    a.money = 0;
    b.money = STARTING_MONEY * 10;
    expireTurn(state, state.deadlineMs!);
    assert.equal(state.decidedBy, 'points');
    assert.equal(state.winnerId, a.id);
  });

  it('most votes wins, even against more points', () => {
    const state = toVoting();
    const [a, b] = state.players;
    const lower = scoreOf(state, a) <= scoreOf(state, b) ? a : b;
    castVote(state, 's1', lower.id, T);
    assert.throws(() => castVote(state, 's1', lower.id, T), /ALREADY_VOTED/);
    assert.throws(() => castVote(state, A, B, T), /NOT_A_SPECTATOR/);
    castVote(state, 's2', lower.id, T);
    assert.equal(state.phase, 'VOTING');
    castVote(state, 's3', lower.id === A ? B : A, T);
    assert.equal(state.phase, 'COMPLETE', 'ends once everyone voted');
    assert.equal(state.winnerId, lower.id);
    assert.equal(state.decidedBy, 'votes');
    assert.deepEqual(projectFor(state, 's1', T).votes, { [lower.id]: 2, [lower.id === A ? B : A]: 1 });
  });

  it('a tied vote (or the vote timing out) falls back to points', () => {
    const state = toVoting();
    castVote(state, 's1', A, T);
    castVote(state, 's2', B, T);
    expireTurn(state, state.deadlineMs!);
    const [a, b] = state.players;
    if (scoreOf(state, a) === scoreOf(state, b)) assert.equal(state.decidedBy, 'draw');
    else {
      assert.equal(state.decidedBy, 'points');
      assert.equal(state.winnerId, scoreOf(state, a) > scoreOf(state, b) ? A : B);
    }
  });

  it('without spectators points decide; a leaving spectator can end the vote', () => {
    const solo = game();
    while (solo.phase !== 'COMPLETE') {
      if (solo.phase === 'BIDDING') passOrOpen(solo);
      else next(solo);
    }
    assert.notEqual(solo.decidedBy, 'votes');
    const state = toVoting();
    castVote(state, 's1', A, T);
    castVote(state, 's2', A, T);
    removeSpectator(state, 's3', T);
    assert.equal(state.phase, 'COMPLETE');
    assert.equal(state.winnerId, A);
  });

  it('spectators cannot bid and players cannot vote', () => {
    const state = game(spectators);
    assert.throws(() => placeBid(state, 's1', 1, T), /NOT_A_PLAYER/);
    const view = projectFor(state, 's1', T);
    assert.equal(view.self?.role, 'spectator');
  });
});

describe('invariants', () => {
  it('every lot gets exactly one owner, max 4 each, money never negative', () => {
    for (const topic of TOPICS) {
      let seed = 7;
      const random: RandomSource = { int: (max) => (seed = (seed * 31 + 11) % 997) % max };
      const state = createGame({ gameId: 'g', matchId: 1, players: [{ id: A, name: 'A' }, { id: B, name: 'B' }], topicId: topic.id, now: T, random });
      let now = T;
      while (state.phase !== 'COMPLETE') {
        if (state.phase === 'BIDDING') {
          const view = projectFor(state, state.turnId!, now);
          const move = botMove(view, random);
          if (move.type === 'bid') placeBid(state, state.turnId!, move.amount, now);
          else passLot(state, state.turnId!, now);
        } else {
          now = state.deadlineMs!;
          expireTurn(state, now);
        }
      }
      const owned = state.players.flatMap((player) => player.items);
      assert.equal(new Set(owned).size, LOT_COUNT, topic.id);
      assert.ok(state.players.every((player) => player.items.length <= MAX_ITEMS && player.money >= 0), topic.id);
    }
  });

  it('forfeit gives the other player the win once', () => {
    const state = game();
    assert.equal(forfeit(state, A, T), true);
    assert.equal(state.winnerId, B);
    assert.equal(forfeit(state, B, T), false);
    assert.throws(() => placeBid(state, B, 1, T), /GAME_OVER/);
  });
});

describe('bot', () => {
  it('always opens a lot it has to open', () => {
    const state = game();
    const move = botMove(projectFor(state, A, T), { int: () => 0 });
    assert.equal(move.type, 'bid');
  });

  it('only ever bids legally, and only moves on its turn', () => {
    const state = game();
    const view = projectFor(state, A, T);
    for (let seed = 0; seed < 3; seed++) {
      const move = botMove(view, { int: (max) => seed % max });
      if (move.type === 'bid') assert.ok(move.amount >= 0 && move.amount <= STARTING_MONEY);
    }
    assert.throws(() => botMove(projectFor(state, B, T), zero), /NOT_BOT_TURN/);
  });

  it('passes once the price is above what the item is worth to it', () => {
    const state = game();
    openLotOf(state, 'good');
    placeBid(state, A, 1, T);
    passLot(state, B, T);
    next(state);
    // Lot 2, Bob (the bot) to act after Alice bids everything she has.
    placeBid(state, B, 1, T);
    placeBid(state, A, 19, T);
    assert.deepEqual(botMove(projectFor(state, B, T), zero), { type: 'pass' });
  });
});
