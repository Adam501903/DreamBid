import { randomInt } from 'node:crypto';
import { ItemKind, TOPIC_IDS, topicById } from './topics';

/**
 * Dream Bid rules engine (docs/GAME_RULES.md). Pure: no sockets, timers or wall clock; callers pass `now` and a
 * random source. Every transition increments `revision`.
 */
export type Phase = 'BIDDING' | 'REVEAL' | 'VOTING' | 'COMPLETE';
export type DecidedBy = 'votes' | 'points' | 'forfeit' | 'draw';

export const STARTING_MONEY = 20;
export const MAX_ITEMS = 4;
export const LOT_COUNT = 8;
export const MAX_SPECTATORS = 4;
export const DEFAULT_TURN_TIMEOUT_MS = 20_000;
/** How long a resolved lot stays on screen (the item flies to its new owner). */
export const REVEAL_MS = 3_000;
/** How long each lot handed out automatically (after a player is full) stays on screen. */
export const AUTO_MS = 2_000;
export const VOTE_MS = 30_000;
/** Extra time on the first turn, so everyone can load the game before anyone can be timed out. */
export const FIRST_CONNECT_GRACE_MS = 30_000;

export interface RandomSource {
  int(maxExclusive: number): number;
}

export const systemRandom: RandomSource = { int: (maxExclusive) => randomInt(maxExclusive) };

export interface Player {
  readonly id: string;
  readonly name: string;
  readonly bot?: true;
  money: number;
  /** Item IDs owned, in the order they were received. */
  items: string[];
}

export interface Spectator {
  readonly id: string;
  readonly name: string;
  /** The player this spectator voted for. */
  vote?: string;
}

/** One auction step: a bid, or a pass when `amount` is absent. */
export interface Bid {
  readonly playerId: string;
  readonly amount?: number;
}

export interface Lot {
  readonly itemId: string;
  bids: Bid[];
  ownerId?: string;
  /** Who paid, and how much: the winner of a good item, or the player who paid to dodge a bad one. */
  payerId?: string;
  price?: number;
  /** Given away without bidding because the other player already had MAX_ITEMS. */
  auto?: true;
}

export interface GameState {
  readonly gameId: string;
  readonly matchId: number;
  readonly practiceMode: boolean;
  readonly turnTimeoutMs: number;
  readonly topicId: string;
  readonly players: readonly [Player, Player];
  spectators: Spectator[];
  /** The full auction order. Only lots up to `currentLot` are ever shown to anyone. */
  readonly lots: Lot[];
  currentLot: number;
  /** The player who must bid or pass now (BIDDING only). */
  turnId?: string;
  phase: Phase;
  revision: number;
  deadlineMs?: number;
  readonly createdAt: number;
  endedAt?: number;
  winnerId?: string;
  decidedBy?: DecidedBy;
  forfeitedBy?: string;
}

export interface LotView {
  readonly itemId: string;
  readonly name: string;
  readonly kind: ItemKind;
  /** Only once the game is over. */
  readonly points?: number;
  readonly bids: readonly Bid[];
  readonly ownerId?: string;
  readonly payerId?: string;
  readonly price?: number;
  readonly auto?: true;
}

export interface GameView {
  readonly protocolVersion: 1;
  readonly gameId: string;
  readonly matchId: number;
  readonly practiceMode: boolean;
  readonly revision: number;
  readonly phase: Phase;
  readonly serverTimeMs: number;
  readonly turnDeadlineMs?: number;
  readonly topic: { readonly id: string; readonly name: string; readonly base: string };
  readonly startingMoney: number;
  readonly maxItems: number;
  readonly lotCount: number;
  readonly currentLot: number;
  /** Lots already auctioned plus the open one; never the ones still to come. */
  readonly lots: readonly LotView[];
  readonly turnPlayerId?: string;
  readonly players: readonly {
    readonly id: string;
    readonly name: string;
    readonly bot?: true;
    readonly money: number;
    readonly itemIds: readonly string[];
    /** Only once the game is over. */
    readonly score?: number;
  }[];
  readonly spectators: readonly { readonly id: string; readonly name: string; readonly voted: boolean }[];
  /** Votes per player, only once the game is over. */
  readonly votes?: Record<string, number>;
  readonly self?:
    | { readonly role: 'player'; readonly playerId: string; readonly canBid: boolean; readonly canPass: boolean; readonly minBid: number; readonly maxBid: number }
    | { readonly role: 'spectator'; readonly playerId: string; readonly canVote: boolean; readonly vote?: string };
  readonly gameOver: boolean;
  readonly winnerId?: string;
  readonly decidedBy?: DecidedBy;
  readonly forfeitedBy?: string;
}

export function createGame(input: {
  gameId: string;
  matchId: number;
  players: readonly { id: string; name: string; bot?: boolean }[];
  spectators?: readonly { id: string; name: string }[];
  topicId?: string;
  practiceMode?: boolean;
  turnTimeoutMs?: number;
  now?: number;
  random?: RandomSource;
}): GameState {
  const random = input.random ?? systemRandom;
  const now = input.now ?? Date.now();
  const spectators = input.spectators ?? [];
  if (!Number.isInteger(input.matchId) || input.matchId < 1) throw new Error('INVALID_MATCH_ID');
  if (input.players.length !== 2 || spectators.length > MAX_SPECTATORS) throw new Error('INVALID_PLAYER_COUNT');
  const everyone = [...input.players, ...spectators];
  if (new Set(everyone.map((person) => person.id)).size !== everyone.length || everyone.some((person) => !person.id.trim() || !person.name.trim())) {
    throw new Error('INVALID_ROSTER');
  }
  const topic = topicById(input.topicId ?? TOPIC_IDS[random.int(TOPIC_IDS.length)]);
  const order = topic.items.map((item) => item.id);
  for (let index = order.length - 1; index > 0; index -= 1) {
    const swap = random.int(index + 1);
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  const turnTimeoutMs = input.turnTimeoutMs ?? DEFAULT_TURN_TIMEOUT_MS;
  const seat = (player: { id: string; name: string; bot?: boolean }): Player => ({
    id: player.id,
    name: player.name,
    ...(player.bot ? { bot: true as const } : {}),
    money: STARTING_MONEY,
    items: [],
  });
  const players: [Player, Player] = [seat(input.players[0]), seat(input.players[1])];
  return {
    gameId: input.gameId,
    matchId: input.matchId,
    practiceMode: input.practiceMode ?? false,
    turnTimeoutMs,
    topicId: topic.id,
    players,
    spectators: spectators.map(({ id, name }) => ({ id, name })),
    lots: order.map((itemId) => ({ itemId, bids: [] })),
    currentLot: 0,
    turnId: players[0].id,
    phase: 'BIDDING',
    revision: 0,
    deadlineMs: now + turnTimeoutMs + FIRST_CONNECT_GRACE_MS,
    createdAt: now,
  };
}

function itemDef(state: GameState, itemId: string) {
  return topicById(state.topicId).items.find((item) => item.id === itemId)!;
}

function seatOf(state: GameState, playerId: string): Player {
  const player = state.players.find((candidate) => candidate.id === playerId);
  if (!player) throw new Error('NOT_A_PLAYER');
  return player;
}

function other(state: GameState, player: Player): Player {
  return state.players[0] === player ? state.players[1] : state.players[0];
}

/** The standing (highest) bid on a lot, if anyone has bid. */
export function highBid(lot: Lot): Bid | undefined {
  for (let index = lot.bids.length - 1; index >= 0; index -= 1) {
    if (lot.bids[index].amount !== undefined) return lot.bids[index];
  }
  return undefined;
}

/** Item points only: money left over is worth nothing. */
export function scoreOf(state: GameState, player: Player): number {
  return player.items.reduce((sum, itemId) => sum + itemDef(state, itemId).points, 0);
}

/** The lowest legal bid for the player whose turn it is: 1 DT to open, otherwise one more than the standing bid. */
function minimumBid(lot: Lot): number {
  const high = highBid(lot);
  return high ? high.amount! + 1 : 1;
}

function requireTurn(state: GameState, playerId: string, expectedLot: number): Player {
  const player = seatOf(state, playerId);
  if (state.phase === 'COMPLETE') throw new Error('GAME_OVER');
  if (state.phase !== 'BIDDING' || expectedLot !== state.currentLot) throw new Error('NOT_BIDDING');
  if (state.turnId !== playerId) throw new Error('NOT_YOUR_TURN');
  return player;
}

/** Opens the lot or raises the standing bid; the other player then raises or passes. */
export function placeBid(state: GameState, playerId: string, amount: number, now: number, lotIndex = state.currentLot): void {
  const player = requireTurn(state, playerId, lotIndex);
  const lot = state.lots[state.currentLot];
  if (!Number.isInteger(amount) || amount < minimumBid(lot) || amount > player.money) throw new Error('INVALID_BID');
  lot.bids.push({ playerId, amount });
  state.turnId = other(state, player).id;
  state.deadlineMs = now + state.turnTimeoutMs;
  state.revision += 1;
}

/**
 * Concedes the lot to the other player at the standing bid (0 if nobody bid). Good item: they buy it.
 * Bad item: they pay to dodge it and the passer takes it.
 */
/** The opener must bid at least 1 DT before anyone can pass, unless they have no money to bid with. */
function mayPass(lot: Lot, player: Player): boolean {
  return highBid(lot) !== undefined || player.money < minimumBid(lot);
}

export function passLot(state: GameState, playerId: string, now: number, lotIndex = state.currentLot): void {
  const passer = requireTurn(state, playerId, lotIndex);
  const lot = state.lots[state.currentLot];
  if (!mayPass(lot, passer)) throw new Error('MUST_OPEN');
  lot.bids.push({ playerId });
  const winner = other(state, passer);
  const price = highBid(lot)?.amount ?? 0;
  winner.money -= price;
  const owner = itemDef(state, lot.itemId).kind === 'good' ? winner : passer;
  owner.items.push(lot.itemId);
  lot.ownerId = owner.id;
  lot.payerId = winner.id;
  lot.price = price;
  state.turnId = undefined;
  state.phase = 'REVEAL';
  state.deadlineMs = now + REVEAL_MS;
  state.revision += 1;
}

/** After a reveal: the next lot opens, or (when a player is full) goes to the other one, or play ends. */
function advance(state: GameState, now: number): void {
  state.currentLot += 1;
  state.revision += 1;
  if (state.currentLot >= LOT_COUNT) {
    endPlay(state, now);
    return;
  }
  const full = state.players.find((player) => player.items.length >= MAX_ITEMS);
  if (full) {
    // One lot at a time, so every client can show each hand-out.
    const receiver = other(state, full);
    const lot = state.lots[state.currentLot];
    receiver.items.push(lot.itemId);
    lot.ownerId = receiver.id;
    lot.auto = true;
    state.phase = 'REVEAL';
    state.deadlineMs = now + AUTO_MS;
    return;
  }
  state.phase = 'BIDDING';
  // Players take turns opening lots.
  state.turnId = state.players[state.currentLot % 2].id;
  state.deadlineMs = now + state.turnTimeoutMs;
}

function endPlay(state: GameState, now: number): void {
  if (state.spectators.length === 0) {
    finish(state, now);
    return;
  }
  state.phase = 'VOTING';
  state.deadlineMs = now + VOTE_MS;
}

/** Most votes wins; points break a tie (and decide alone without spectators); equal points is a draw. */
function finish(state: GameState, now: number, forfeitedBy?: string): void {
  state.phase = 'COMPLETE';
  state.deadlineMs = undefined;
  state.turnId = undefined;
  state.endedAt = now;
  if (forfeitedBy) {
    state.forfeitedBy = forfeitedBy;
    state.winnerId = other(state, seatOf(state, forfeitedBy)).id;
    state.decidedBy = 'forfeit';
    return;
  }
  const [a, b] = state.players;
  const votes = voteTally(state);
  const scoreA = scoreOf(state, a);
  const scoreB = scoreOf(state, b);
  if (votes[a.id] !== votes[b.id]) {
    state.winnerId = votes[a.id] > votes[b.id] ? a.id : b.id;
    state.decidedBy = 'votes';
  } else if (scoreA !== scoreB) {
    state.winnerId = scoreA > scoreB ? a.id : b.id;
    state.decidedBy = 'points';
  } else {
    state.decidedBy = 'draw';
  }
}

function voteTally(state: GameState): Record<string, number> {
  const tally: Record<string, number> = Object.fromEntries(state.players.map((player) => [player.id, 0]));
  for (const spectator of state.spectators) if (spectator.vote) tally[spectator.vote] += 1;
  return tally;
}

function finishIfAllVoted(state: GameState, now: number): void {
  if (state.phase === 'VOTING' && state.spectators.every((spectator) => spectator.vote !== undefined)) finish(state, now);
}

/** A spectator's single, final vote for the better dream. Voting ends early once everyone has voted. */
export function castVote(state: GameState, spectatorId: string, playerId: string, now: number): void {
  const spectator = state.spectators.find((candidate) => candidate.id === spectatorId);
  if (!spectator) throw new Error('NOT_A_SPECTATOR');
  if (state.phase !== 'VOTING') throw new Error('NOT_VOTING');
  if (!state.players.some((player) => player.id === playerId)) throw new Error('INVALID_VOTE');
  if (spectator.vote !== undefined) throw new Error('ALREADY_VOTED');
  spectator.vote = playerId;
  state.revision += 1;
  finishIfAllVoted(state, now);
}

/** A spectator walked away: their vote, if any, no longer counts. */
export function removeSpectator(state: GameState, spectatorId: string, now: number): boolean {
  const before = state.spectators.length;
  if (state.phase === 'COMPLETE') return false;
  state.spectators = state.spectators.filter((spectator) => spectator.id !== spectatorId);
  if (state.spectators.length === before) return false;
  state.revision += 1;
  finishIfAllVoted(state, now);
  return true;
}

/** Timer callback. Does nothing before the deadline, so a stale or early timer is harmless. */
export function expireTurn(state: GameState, now: number): void {
  if (state.deadlineMs === undefined || now < state.deadlineMs) return;
  if (state.phase === 'BIDDING') {
    // A timed-out opener bids the minimum; anyone else passes.
    const lot = state.lots[state.currentLot];
    const player = seatOf(state, state.turnId!);
    if (mayPass(lot, player)) passLot(state, player.id, now);
    else placeBid(state, player.id, minimumBid(lot), now);
  }
  else if (state.phase === 'REVEAL') advance(state, now);
  else if (state.phase === 'VOTING') {
    finish(state, now);
    state.revision += 1;
  }
}

/** Leaving or being removed forfeits: the other player wins. No effect once the game is over. */
export function forfeit(state: GameState, playerId: string, now: number): boolean {
  seatOf(state, playerId);
  if (state.phase === 'COMPLETE') return false;
  finish(state, now, playerId);
  state.revision += 1;
  return true;
}

export function isMember(state: GameState, id: string): boolean {
  return state.players.some((player) => player.id === id) || state.spectators.some((spectator) => spectator.id === id);
}

/** What anyone in the game may see. Future lots, item points and scores are left out until the end. */
function publicView(state: GameState, now: number): Omit<GameView, 'self'> {
  const topic = topicById(state.topicId);
  const over = state.phase === 'COMPLETE';
  const visible = over || state.phase === 'VOTING' ? LOT_COUNT : Math.min(state.currentLot + 1, LOT_COUNT);
  return {
    protocolVersion: 1,
    gameId: state.gameId,
    matchId: state.matchId,
    practiceMode: state.practiceMode,
    revision: state.revision,
    phase: state.phase,
    serverTimeMs: now,
    ...(state.deadlineMs !== undefined ? { turnDeadlineMs: state.deadlineMs } : {}),
    topic: { id: topic.id, name: topic.name, base: topic.base },
    startingMoney: STARTING_MONEY,
    maxItems: MAX_ITEMS,
    lotCount: LOT_COUNT,
    currentLot: state.currentLot,
    lots: state.lots.slice(0, visible).map((lot) => {
      const def = itemDef(state, lot.itemId);
      return {
        itemId: lot.itemId,
        name: def.name,
        kind: def.kind,
        ...(over ? { points: def.points } : {}),
        bids: lot.bids.map((bid) => ({ ...bid })),
        ...(lot.ownerId ? { ownerId: lot.ownerId } : {}),
        ...(lot.payerId ? { payerId: lot.payerId, price: lot.price } : {}),
        ...(lot.auto ? { auto: true as const } : {}),
      };
    }),
    ...(state.turnId ? { turnPlayerId: state.turnId } : {}),
    players: state.players.map((player) => ({
      id: player.id,
      name: player.name,
      ...(player.bot ? { bot: true as const } : {}),
      money: player.money,
      itemIds: [...player.items],
      ...(over ? { score: scoreOf(state, player) } : {}),
    })),
    spectators: state.spectators.map((spectator) => ({ id: spectator.id, name: spectator.name, voted: spectator.vote !== undefined })),
    ...(over ? { votes: voteTally(state) } : {}),
    gameOver: over,
    ...(state.winnerId ? { winnerId: state.winnerId } : {}),
    ...(state.decidedBy ? { decidedBy: state.decidedBy } : {}),
    ...(state.forfeitedBy ? { forfeitedBy: state.forfeitedBy } : {}),
  };
}

/** The view for a player or spectator of this game. */
export function projectFor(state: GameState, viewerId: string, now = Date.now()): GameView {
  const player = state.players.find((candidate) => candidate.id === viewerId);
  if (player) {
    const lot = state.lots[state.currentLot];
    const canBid = state.phase === 'BIDDING' && state.turnId === viewerId;
    return {
      ...publicView(state, now),
      self: {
        role: 'player',
        playerId: viewerId,
        canBid,
        canPass: canBid && mayPass(lot, player),
        minBid: lot && canBid ? minimumBid(lot) : 0,
        maxBid: player.money,
      },
    };
  }
  const spectator = state.spectators.find((candidate) => candidate.id === viewerId);
  if (!spectator) throw new Error('NOT_A_PLAYER');
  return {
    ...publicView(state, now),
    self: {
      role: 'spectator',
      playerId: viewerId,
      canVote: state.phase === 'VOTING' && spectator.vote === undefined,
      ...(spectator.vote ? { vote: spectator.vote } : {}),
    },
  };
}

export function projectForSpectator(state: GameState, now = Date.now()): GameView {
  return publicView(state, now);
}
