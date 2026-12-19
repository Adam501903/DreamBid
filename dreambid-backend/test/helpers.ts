import type { GameState } from '../src/domain/dreambid';

/** The parts of GameService tests drive directly, so a game can finish without waiting for real timers. */
interface ServiceInternals {
  games: Map<string, GameState>;
  expire(gameId: string): void;
}

export function gameOf(service: object, gameId: string): GameState {
  return (service as unknown as ServiceInternals).games.get(gameId)!;
}

/** Fires the current deadline now (ends a reveal or the vote, or times out the player to act). */
export function fireDeadline(service: object, gameId: string): void {
  gameOf(service, gameId).deadlineMs = 0;
  (service as unknown as ServiceInternals).expire(gameId);
}

/** Plays until voting or the end: the player to act opens at 1, and the other passes. */
export function playLots(service: {
  submitBid(gameId: string, playerId: string, amount: number, actionId: string, expectedRevision: number): number;
  submitPass(gameId: string, playerId: string, actionId: string, expectedRevision: number): number;
}, gameId: string): void {
  for (;;) {
    const game = gameOf(service, gameId);
    if (game.phase === 'VOTING' || game.phase === 'COMPLETE') return;
    if (game.phase === 'REVEAL') {
      fireDeadline(service, gameId);
      continue;
    }
    const opener = game.turnId!;
    if (game.lots[game.currentLot].bids.length === 0 && game.players.find((player) => player.id === opener)!.money > 0) {
      service.submitBid(gameId, opener, 1, `bid_${opener}_${game.revision}`, game.revision);
    } else {
      service.submitPass(gameId, opener, `pass_${opener}_${game.revision}`, game.revision);
    }
  }
}
