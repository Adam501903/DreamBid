import assert from 'node:assert/strict';
import { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { after, before, describe, it } from 'node:test';
import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io, Socket } from 'socket.io-client';
// Compiled by `npm test` into dist-test/ (Nest DI needs tsc's decorator metadata).
import { AppModule } from '../dist-test/app.module';
import { GameService } from '../dist-test/game/game.service';
import type { GameView } from '../src/domain/dreambid';
import { signInternalRequest } from '../src/platform/platform.client';
import { fireDeadline } from './helpers';

const SECRET = 'gateway-test-secret';
type Ack = GameView & { success?: false; code?: string };

describe('HTTP and Socket.IO integration', () => {
  let app: INestApplication | undefined;
  let origin = '';
  const sockets: Socket[] = [];

  before(async () => {
    process.env.NODE_ENV = 'development';
    process.env.DEV_AUTH_ENABLED = 'true';
    process.env.INTERNAL_API_SECRET = SECRET;
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  });

  after(async () => {
    for (const socket of sockets) socket.disconnect();
    if (app) await app.close();
  });

  const internal = (path: string, body: object) => {
    const { payload, headers } = signInternalRequest(body, SECRET);
    return fetch(`${origin}${path}`, { method: 'POST', headers, body: payload });
  };
  const dev = async (path: string, body?: object) => (await fetch(`${origin}/api/dev${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })).json() as Promise<Record<string, unknown>>;

  async function join(playerId: string, gameId: string): Promise<[Socket, Ack]> {
    const socket = io(origin, { transports: ['websocket'], auth: { token: `dev:${playerId}` }, forceNew: true });
    sockets.push(socket);
    await once(socket, 'connect');
    return [socket, await socket.emitWithAck('join-game', { gameId, playerId }) as Ack];
  }

  function nextSync(socket: Socket, match: (view: GameView) => boolean): Promise<GameView> {
    return new Promise((resolve) => {
      const listener = (view: GameView) => {
        if (!match(view)) return;
        socket.off('game-state-sync', listener);
        resolve(view);
      };
      socket.on('game-state-sync', listener);
    });
  }

  it('signed initialize, then a full open auction over Socket.IO with upcoming lots hidden', async () => {
    const body = { matchId: 77, players: [{ id: 'alice', name: 'Alice' }, { id: 'bob', name: 'Bob' }], gameConfig: { topic: 'island' } };
    assert.equal((await fetch(`${origin}/api/games/initialize`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status, 401);
    const { data } = await (await internal('/api/games/initialize', body)).json() as { data: { gameId: string } };
    const [alice, first] = await join('alice', data.gameId);
    const [bob] = await join('bob', data.gameId);
    assert.equal(first.topic.id, 'island');
    assert.equal(first.lots.length, 1, 'only the open lot is visible');
    assert.equal(first.turnPlayerId, 'alice');

    const spoof = await alice.emitWithAck('join-game', { gameId: data.gameId, playerId: 'bob' }) as Ack;
    assert.equal(spoof.code, 'UNAUTHORIZED');
    const outOfTurn = await bob.emitWithAck('place-bid', { amount: 1, actionId: 'bob_bid_early', expectedRevision: 0 }) as Ack;
    assert.equal(outOfTurn.code, 'CONFLICT');

    const bobSees = nextSync(bob, (view) => view.turnPlayerId === 'bob');
    await alice.emitWithAck('place-bid', { amount: 3, actionId: 'alice_bid_0', expectedRevision: 0 });
    const seen = await bobSees;
    assert.deepEqual(seen.lots[0].bids, [{ playerId: 'alice', amount: 3 }], 'the bid is shown to the other player');
    const stale = await bob.emitWithAck('place-bid', { amount: 4, actionId: 'bob_bid_stale', expectedRevision: 0 }) as Ack;
    assert.equal(stale.code, 'STALE_REVISION');

    const service = app!.get(GameService);
    const over = nextSync(alice, (view) => view.gameOver);
    let view = seen;
    while (!view.gameOver) {
      const mover = view.turnPlayerId === 'alice' ? alice : bob;
      const nextView = nextSync(alice, (snapshot) => snapshot.revision > view.revision);
      if (view.phase === 'REVEAL') fireDeadline(service, data.gameId);
      else if (view.lots[view.currentLot].bids.length === 0) await mover.emitWithAck('place-bid', { amount: 1, actionId: `open_lot_${view.revision}`, expectedRevision: view.revision });
      else await mover.emitWithAck('pass-lot', { actionId: `pass_lot_${view.revision}`, expectedRevision: view.revision });
      view = await nextView;
      if (!view.gameOver) assert.ok(view.lots.length <= view.currentLot + 1);
    }
    const final = await over;
    assert.equal(final.lots.length, 8);
    assert.equal(typeof final.players[0].score, 'number');
    assert.notEqual(final.decidedBy, 'votes');
    assert.deepEqual(await (await internal(`/api/games/${data.gameId}/internal-status`, {})).json(), { success: true, rejoinable: false, gameEnded: true });
  });

  it('dev lobby: three join, two are drafted, the third spectates and votes', async () => {
    const lobby = await dev('/lobbies', { playerId: 'h1', name: 'Host', maxPlayers: 3 });
    await dev(`/lobbies/${lobby.id}/join`, { playerId: 'h2', name: 'Two' });
    await dev(`/lobbies/${lobby.id}/join`, { playerId: 'h3', name: 'Three' });
    assert.equal(((await dev('/lobbies')).lobbies as unknown[]).length >= 1, true);
    const started = await dev(`/lobbies/${lobby.id}/start`, { playerId: 'h1' });
    const gameId = started.gameId as string;
    const views = await Promise.all(['h1', 'h2', 'h3'].map((id) => join(id, gameId)));
    const spectatorIndex = views.findIndex(([, view]) => view.self?.role === 'spectator');
    assert.ok(spectatorIndex >= 0);
    const [spectator, spectatorView] = views[spectatorIndex];
    const [p1, p2] = spectatorView.players;
    const tooEarly = await spectator.emitWithAck('cast-vote', { playerId: p1.id, actionId: 'vote_early' }) as Ack;
    assert.equal(tooEarly.code, 'CONFLICT');
    const bidBySpectator = await spectator.emitWithAck('place-bid', { amount: 1, actionId: 'spec_bid_1', expectedRevision: 0 }) as Ack;
    assert.notEqual(bidBySpectator.success, true);

    const service = app!.get(GameService);
    const sockets = Object.fromEntries(views.map(([socket, view]) => [view.self!.playerId, socket]));
    let view = spectatorView;
    while (view.phase !== 'VOTING') {
      const nextView = nextSync(spectator, (snapshot) => snapshot.revision > view.revision);
      if (view.phase === 'REVEAL') fireDeadline(service, gameId);
      else if (view.lots[view.currentLot].bids.length === 0) await sockets[view.turnPlayerId!].emitWithAck('place-bid', { amount: 1, actionId: `open_lot_${view.revision}`, expectedRevision: view.revision });
      else await sockets[view.turnPlayerId!].emitWithAck('pass-lot', { actionId: `pass_lot_${view.revision}`, expectedRevision: view.revision });
      view = await nextView;
    }
    const ended = once(sockets[p2.id], 'game-ended');
    const vote = await spectator.emitWithAck('cast-vote', { playerId: p2.id, actionId: 'vote_final' }) as { success: boolean };
    assert.equal(vote.success, true);
    const final = (await ended)[0] as GameView;
    assert.equal(final.winnerId, p2.id);
    assert.equal(final.decidedBy, 'votes');
    assert.equal((await dev(`/lobbies/${lobby.id}`)).status, 'WAITING');
  });

  it('leave-game forfeits to the opponent', async () => {
    const { data } = await (await internal('/api/games/initialize', { matchId: 78, players: [{ id: 'carol', name: 'Carol' }, { id: 'dave', name: 'Dave' }] })).json() as { data: { gameId: string } };
    const [carol] = await join('carol', data.gameId);
    const [dave] = await join('dave', data.gameId);
    const exited = once(carol, 'player-exited');
    const ended = once(dave, 'game-ended');
    const left = await carol.emitWithAck('leave-game', { gameId: data.gameId }) as { winnerId: string };
    assert.equal(left.winnerId, 'dave');
    assert.deepEqual((await exited)[0], { playerId: 'carol', reason: 'ABANDON' });
    assert.equal(((await ended)[0] as GameView).decidedBy, 'forfeit');
  });
});
