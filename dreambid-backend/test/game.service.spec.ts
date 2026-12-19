import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { GameService } from '../src/game/game.service';
import { fireDeadline, gameOf, playLots } from './helpers';

const players = [{ id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' }];
const waitFor = async (condition: () => boolean) => {
  for (let i = 0; i < 200 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(condition());
};

describe('GameService', () => {
  let games: GameService;
  afterEach(() => games?.beforeApplicationShutdown());

  it('initialize is idempotent per match and validates roster and config', () => {
    games = new GameService();
    const first = games.initialize({ matchId: 1, players, gameConfig: { topic: 'car' } });
    assert.deepEqual(games.initialize({ matchId: 1, players, gameConfig: { topic: 'car' } }), first);
    assert.throws(() => games.initialize({ matchId: 1, players: [players[1], players[0]], gameConfig: { topic: 'car' } }), /different roster/);
    assert.throws(() => games.initialize({ matchId: 2, players, gameConfig: { topic: 'no-such-topic' } }), /topic must be one of/);
    assert.throws(() => games.initialize({ matchId: 2, players, gameConfig: { rounds: 3 } }), /Unsupported/);
    assert.throws(() => games.initialize({ matchId: 2, players: [players[0], players[0]] }), /unique/);
  });

  it('checks the revision for turns and deduplicates retried actions', () => {
    games = new GameService();
    const { gameId } = games.initialize({ matchId: 3, players }).data;
    const revision = games.submitBid(gameId, 'alice', 2, 'action_one', 0);
    assert.equal(games.submitBid(gameId, 'alice', 2, 'action_one', 0), revision);
    assert.throws(() => games.submitBid(gameId, 'alice', 3, 'action_one', 0), /reused/);
    assert.throws(() => games.submitBid(gameId, 'bob', 3, 'action_two', 0), /Stale/);
    assert.throws(() => games.submitBid(gameId, 'alice', 3, 'action_three', revision), /not your turn/);
    assert.throws(() => games.stateFor(gameId, 'mallory'), /not part/);
  });

  it('lobby: alone you play the bot, which bids on its own', async () => {
    games = new GameService();
    games.botDelayMs = 0;
    const lobby = games.createLobby('solo', 'Solo', 4);
    const { gameId } = games.startLobby(lobby.id, 'solo');
    const game = gameOf(games, gameId!);
    const bot = game.players.find((player) => player.bot)!;
    assert.ok(bot);
    // Play the human's turns until the end (open at 1 DT, otherwise pass); the bot answers by itself.
    const humanMove = () => {
      const lot = game.lots[game.currentLot];
      const money = game.players.find((player) => player.id === 'solo')!.money;
      if (lot.bids.length === 0 && money >= 1) games.submitBid(gameId!, 'solo', 1, `solo_open_${game.revision}`, game.revision);
      else games.submitPass(gameId!, 'solo', `solo_pass_${game.revision}`, game.revision);
    };
    if (game.turnId !== 'solo') await waitFor(() => game.turnId === 'solo' || game.phase !== 'BIDDING');
    for (let step = 0; step < 400 && game.phase !== 'COMPLETE'; step++) {
      if (game.phase === 'REVEAL') fireDeadline(games, gameId!);
      else if (game.turnId === 'solo') humanMove();
      else await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(game.phase, 'COMPLETE');
    assert.equal(game.decidedBy === 'points' || game.decidedBy === 'draw', true);
    assert.equal(games.getLobby(lobby.id).status, 'WAITING', 'the lobby reopens after the game');
  });

  it('lobby: two of six are drafted to play, four spectate and vote', () => {
    games = new GameService();
    const lobby = games.createLobby('p1', 'P1', 6);
    for (const id of ['p2', 'p3', 'p4', 'p5', 'p6']) games.joinLobby(lobby.id, id, id.toUpperCase());
    assert.throws(() => games.joinLobby(lobby.id, 'p7', 'P7'), /full/);
    assert.throws(() => games.startLobby(lobby.id, 'p2'), /host/);
    const { gameId } = games.startLobby(lobby.id, 'p1');
    const game = gameOf(games, gameId!);
    assert.equal(game.players.length, 2);
    assert.equal(game.spectators.length, 4);
    playLots(games, gameId!);
    assert.equal(game.phase, 'VOTING');
    const [a] = game.players;
    for (const spectator of game.spectators) games.submitVote(gameId!, spectator.id, a.id, `vote_${spectator.id}`);
    assert.equal(game.phase, 'COMPLETE');
    assert.equal(game.winnerId, a.id);
    assert.equal(game.decidedBy, 'votes');
  });

  it('private lobbies need the passcode; a leaving player forfeits, a leaving spectator does not', () => {
    games = new GameService();
    const lobby = games.createLobby('p1', 'P1', 3, true);
    assert.throws(() => games.joinLobby(lobby.id, 'p2', 'P2', '0000' === lobby.passcode ? '1111' : '0000'), /passcode/);
    games.joinLobby(lobby.id, 'p2', 'P2', lobby.passcode);
    games.joinLobby(lobby.id, 'p3', 'P3', lobby.passcode);
    const { gameId } = games.startLobby(lobby.id, 'p1');
    const game = gameOf(games, gameId!);
    const spectator = game.spectators[0].id;
    games.leave(gameId!, spectator);
    assert.equal(game.spectators.length, 0);
    assert.equal(game.phase, 'BIDDING');
    games.leave(gameId!, game.players[0].id);
    assert.equal(game.winnerId, game.players[1].id);
    assert.equal(game.decidedBy, 'forfeit');
  });
});
