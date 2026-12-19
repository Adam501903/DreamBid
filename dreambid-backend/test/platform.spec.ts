import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { ExecutionContext } from '@nestjs/common';
import { InternalAuthGuard } from '../src/auth/internal-auth.guard';
import { GameService } from '../src/game/game.service';
import { signInternalRequest } from '../src/platform/platform.client';
import { PlatformSyncService } from '../src/platform/platform-sync.service';
import { PlatformConfig } from '../src/platform/platform.config';
import { PlatformStub, startPlatformStub } from '../scripts/platform-stub';
import { playLots } from './helpers';

const SECRET = 'platform-test-secret';
const players = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];

async function waitFor(condition: () => boolean, what: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe('Platform reporting', () => {
  let stub: PlatformStub;
  let games: GameService;
  let sync: PlatformSyncService;
  let matchId = 9000;
  const calls = (path: string) => stub.calls.filter((call) => call.path === path);

  before(async () => {
    stub = await startPlatformStub({ secret: SECRET });
  });
  after(async () => {
    await stub.close();
  });
  beforeEach(() => {
    stub.calls.length = 0;
    stub.setMode('ok');
    games = new GameService();
    const config: PlatformConfig = {
      baseUrl: stub.url,
      secret: SECRET,
      heartbeatMs: 40,
      requestTimeoutMs: 1000,
      retryBaseMs: 10,
      retryMaxMs: 40,
      maxAttempts: 5,
    };
    sync = new PlatformSyncService(games, config);
    sync.onApplicationBootstrap();
  });
  afterEach(async () => {
    await waitFor(() => sync.report().pending.length === 0, 'the queue to drain');
    sync.beforeApplicationShutdown();
    games.beforeApplicationShutdown();
  });

  it('signs requests exactly as the platform guard verifies them, including empty bodies', () => {
    process.env.INTERNAL_API_SECRET = SECRET;
    const guard = new InternalAuthGuard();
    for (const body of [{ gameBackendId: 'g-1', nested: { a: [1, 2] } }, {}]) {
      const { payload, headers } = signInternalRequest(body, SECRET);
      const context = {
        switchToHttp: () => ({ getRequest: () => ({ headers, body: JSON.parse(payload) }) }),
      } as unknown as ExecutionContext;
      assert.equal(guard.canActivate(context), true);
    }
  });

  it('sends heartbeats for active matches, then match finish and session end once, when the match is over', async () => {
    const { data } = games.initialize({ matchId: ++matchId, players });
    await waitFor(() => calls('/game-sessions/game-heartbeat/bulk').length > 0, 'a heartbeat');
    assert.deepEqual(calls('/game-sessions/game-heartbeat/bulk')[0].body, { gameBackendIds: [data.gameId] });

    playLots(games, data.gameId);
    await waitFor(() => sync.report().pending.length === 0 && calls('/game-sessions/end').length > 0, 'settlement');
    const finishes = calls(`/matches/${matchId}/finish`);
    assert.equal(finishes.length, 1, 'reported once');
    assert.equal(finishes[0].signatureValid, true);
    const summary = games.platformSummary(data.gameId)!;
    assert.deepEqual(finishes[0].body, {
      results: summary.players.map((player) => ({
        userUid: player.id,
        result: player.result,
        score: player.score,
        placement: player.result === 'lose' ? 2 : 1,
      })),
      statsAlreadyProcessed: false,
    });
    assert.deepEqual(calls('/game-sessions/end')[0].body, { gameBackendId: data.gameId });

    stub.calls.length = 0;
    games.abandon(data.gameId, 'a', 'ABANDON');
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(stub.calls.length, 0, 'finished matches leave the heartbeat and are never settled twice');
  });

  it('a player leaving forfeits: exit reports, then a win for the other player', async () => {
    const { data } = games.initialize({ matchId: ++matchId, players });
    games.abandon(data.gameId, 'b', 'ABANDON', true);
    await waitFor(() => calls('/game-sessions/end').length === 1, 'session end');
    assert.deepEqual(calls('/game-sessions/player-exit')[0].body, { userId: 'b', reason: 'ABANDON' });
    assert.deepEqual(calls('/matches/player-exit')[0].body, { userUid: 'b', exitReason: 'ABANDON', matchId });
    const results = (calls(`/matches/${matchId}/finish`)[0].body as { results: { userUid: string; result: string }[] }).results;
    assert.deepEqual(results.map((result) => [result.userUid, result.result]), [['a', 'win'], ['b', 'lose']]);

    // The platform's own internal-abandon is not echoed back as an exit.
    stub.calls.length = 0;
    const other = games.initialize({ matchId: ++matchId, players });
    games.abandon(other.data.gameId, 'a', 'AFK_KICK');
    await waitFor(() => calls('/game-sessions/end').length === 1, 'session end');
    assert.equal(calls('/game-sessions/player-exit').length, 0);
  });

  it('retries failures with the identical body, and parks rejected reports for an operator', async () => {
    stub.setMode('ok', 2);
    const { data } = games.initialize({ matchId: ++matchId, players });
    games.abandon(data.gameId, 'a', 'ABANDON');
    await waitFor(() => calls(`/matches/${matchId}/finish`).some((call) => call.answeredWith === 200), 'match finish after retries');
    const attempts = calls(`/matches/${matchId}/finish`);
    assert.ok(attempts.length >= 2);
    assert.ok(attempts.slice(1).every((call) => call.duplicate), 'retries resend the same body');
    await waitFor(() => sync.report().pending.length === 0, 'the first match to finish reporting');

    stub.calls.length = 0;
    stub.setMode('reject');
    const rejected = games.initialize({ matchId: ++matchId, players });
    games.abandon(rejected.data.gameId, 'a', 'ABANDON');
    await waitFor(() => sync.report().exhausted.length === 2, 'both reports to give up');
    assert.match(sync.report().exhausted[0].lastError!, /HTTP 400/);
    stub.setMode('ok');
    assert.deepEqual(sync.retryExhausted(), { requeued: 2 });
    await waitFor(() => sync.report().exhausted.length === 0 && sync.report().pending.length === 0, 'operator retry');
  });

  it('never reports development lobby games', async () => {
    const lobby = games.createLobby('x', 'X', 2);
    games.joinLobby(lobby.id, 'y', 'Y');
    const gameId = games.startLobby(lobby.id, 'x').gameId!;
    games.leave(gameId, 'x');
    await new Promise((resolve) => setTimeout(resolve, 120));
    assert.equal(stub.calls.length, 0);
  });
});
