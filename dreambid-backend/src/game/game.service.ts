import {
  BadRequestException,
  BeforeApplicationShutdown,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { botMove } from '../bots/bot';
import { RateLimiter } from '../common/rate-limiter';
import {
  castVote,
  createGame,
  DEFAULT_TURN_TIMEOUT_MS,
  expireTurn,
  forfeit,
  GameState,
  isMember,
  MAX_SPECTATORS,
  passLot,
  placeBid,
  projectFor,
  RandomSource,
  removeSpectator,
  scoreOf,
  systemRandom,
} from '../domain/dreambid';
import { TOPIC_IDS } from '../domain/topics';
import { InitializeGameDto } from './game.dto';

/** A player removed from the game: their own leave, or the platform's abandon. */
export interface KickedPlayer {
  playerId: string;
  reason: 'ABANDON' | 'AFK_KICK' | 'DISCONNECT';
}

export interface PlatformGameSummary {
  gameId: string;
  matchId: number;
  ended: boolean;
  players: { id: string; score: number; result: 'win' | 'lose' | 'draw' }[];
}

export type GameChangeListener = (gameId: string, kicked: KickedPlayer[]) => void;

interface Lobby {
  id: string;
  ownerId: string;
  maxPlayers: number;
  passcode?: string;
  /** Join order; the owner is always the earliest remaining joiner. */
  players: { id: string; name: string }[];
  status: 'WAITING' | 'STARTED';
  gameId?: string;
  previousGameIds: string[];
}

const TURN_TIMEOUT_LIMITS_SECONDS = { min: 10, max: 300 };
/** Finished games stay readable (end screen, internal-status) this long, then are dropped from memory. */
export const FINISHED_GAME_RETENTION_MS = 60 * 60 * 1000;
/** The bot "thinks" this long, plus up to BOT_JITTER_MS, before it bids or passes. */
const BOT_DELAY_MS = 1_200;
const BOT_JITTER_MS = 1_000;

@Injectable()
export class GameService implements BeforeApplicationShutdown {
  private readonly games = new Map<string, GameState>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly botTimers = new Map<string, NodeJS.Timeout>();
  private readonly changeListeners: GameChangeListener[] = [];
  private readonly matchGames = new Map<number, { fingerprint: string; gameId: string }>();
  private readonly actions = new Map<string, { fingerprint: string; revision: number }>();
  private readonly lobbies = new Map<string, Lobby>();
  // A 4-digit passcode has 10,000 values: after 5 wrong guesses a lobby refuses passcodes for the rest of the minute.
  private readonly passcodeFailures = new RateLimiter(5, 60_000);
  private shuttingDown = false;
  /** Tests make the draft and the bot deterministic and instant. */
  random: RandomSource = systemRandom;
  botDelayMs = BOT_DELAY_MS;

  /** Platform launch: exactly two human players, no spectators. */
  initialize(input: InitializeGameDto): { success: true; data: { gameId: string; matchId: number } } {
    const ids = input.players.map((player) => player.id);
    if (new Set(ids).size !== ids.length) throw new ConflictException('Player IDs must be unique');
    if (input.allowSpectating === true) throw new ConflictException('Spectator access is not available');
    const config = this.parseGameConfig(input.gameConfig ?? {});
    const players = input.players.map(({ id, name }) => ({ id, name }));
    const fingerprint = createHash('sha256').update(JSON.stringify({ players, ...config })).digest('hex');
    const existing = this.matchGames.get(input.matchId);
    if (existing) {
      if (existing.fingerprint !== fingerprint) throw new ConflictException('Match was initialized with a different roster');
      return { success: true, data: { gameId: existing.gameId, matchId: input.matchId } };
    }
    const gameId = this.createInstance({ matchId: input.matchId, players, ...config });
    this.matchGames.set(input.matchId, { fingerprint, gameId });
    return { success: true, data: { gameId, matchId: input.matchId } };
  }

  /** Called after every change, from any source (socket, HTTP, timer or bot). */
  onGameChanged(listener: GameChangeListener): void {
    this.changeListeners.push(listener);
  }

  /** Lifecycle facts for a match ElBat7a created through `initialize`; undefined for dev lobby games. */
  platformSummary(gameId: string): PlatformGameSummary | undefined {
    const game = this.games.get(gameId);
    if (!game || game.practiceMode) return undefined;
    const ended = game.phase === 'COMPLETE';
    return {
      gameId,
      matchId: game.matchId,
      ended,
      players: game.players.map((player) => ({
        id: player.id,
        score: scoreOf(game, player),
        result: !ended || game.winnerId === undefined ? 'draw' : game.winnerId === player.id ? 'win' : 'lose',
      })),
    };
  }

  activePlatformGameIds(): string[] {
    return [...this.games.values()].filter((game) => !game.practiceMode && game.phase !== 'COMPLETE').map((game) => game.gameId);
  }

  isReady(): boolean {
    return !this.shuttingDown;
  }

  beforeApplicationShutdown(): void {
    this.shuttingDown = true;
    for (const timer of [...this.timers.values(), ...this.botTimers.values()]) clearTimeout(timer);
    this.timers.clear();
    this.botTimers.clear();
  }

  // ----- Development lobbies (never in production; the platform owns real lobbies) -----

  listLobbies() {
    return { lobbies: [...this.lobbies.values()].filter((lobby) => lobby.status === 'WAITING').map((lobby) => this.lobbyView(lobby)) };
  }

  createLobby(playerId: string, name: string, maxPlayers: number, isPrivate = false) {
    const lobby: Lobby = {
      id: randomUUID(),
      ownerId: playerId,
      maxPlayers,
      passcode: isPrivate ? randomInt(10000).toString().padStart(4, '0') : undefined,
      players: [{ id: playerId, name }],
      status: 'WAITING',
      previousGameIds: [],
    };
    this.lobbies.set(lobby.id, lobby);
    // Only the creator ever receives the passcode, so they can share it.
    return { ...this.lobbyView(lobby), ...(lobby.passcode ? { passcode: lobby.passcode } : {}) };
  }

  getLobby(lobbyId: string) {
    return this.lobbyView(this.getLobbyRecord(lobbyId));
  }

  joinLobby(lobbyId: string, playerId: string, name: string, passcode?: string) {
    const lobby = this.getLobbyRecord(lobbyId);
    if (lobby.passcode) {
      if (this.passcodeFailures.blocked(lobbyId)) {
        throw new HttpException('Too many wrong passcodes; try again in a minute', HttpStatus.TOO_MANY_REQUESTS);
      }
      if (passcode !== lobby.passcode) {
        this.passcodeFailures.hit(lobbyId);
        throw new ForbiddenException('Incorrect lobby passcode');
      }
    }
    if (lobby.players.some((player) => player.id === playerId)) return this.lobbyView(lobby);
    if (lobby.status !== 'WAITING') throw new ConflictException('This lobby is playing; try again after the game');
    if (lobby.players.length >= lobby.maxPlayers) throw new ConflictException('This lobby is full');
    lobby.players.push({ id: playerId, name });
    return this.lobbyView(lobby);
  }

  /**
   * The owner starts: alone, against the bot; otherwise two players are drafted at random to play and everyone
   * else spectates and votes.
   */
  startLobby(lobbyId: string, playerId: string) {
    const lobby = this.getLobbyRecord(lobbyId);
    if (lobby.ownerId !== playerId) throw new ForbiddenException('Only the lobby host can start the game');
    if (lobby.status !== 'WAITING') return this.lobbyView(lobby);
    const roster = [...lobby.players];
    for (let index = roster.length - 1; index > 0; index -= 1) {
      const swap = this.random.int(index + 1);
      [roster[index], roster[swap]] = [roster[swap], roster[index]];
    }
    const players = roster.length === 1
      ? [roster[0], { id: `bot-${randomUUID().slice(0, 8)}`, name: 'Robo Bidder', bot: true }]
      : roster.slice(0, 2);
    const gameId = this.createInstance({
      matchId: Date.now() * 1000 + randomInt(1000),
      players,
      spectators: roster.slice(2, 2 + MAX_SPECTATORS),
      practiceMode: true,
    });
    lobby.status = 'STARTED';
    lobby.gameId = gameId;
    return this.lobbyView(lobby);
  }

  leaveLobby(lobbyId: string, playerId: string) {
    const lobby = this.getLobbyRecord(lobbyId);
    lobby.players = lobby.players.filter((player) => player.id !== playerId);
    if (lobby.players.length === 0) {
      this.lobbies.delete(lobbyId);
      return { success: true, deleted: true };
    }
    // Players stay in join order, so the earliest remaining joiner inherits the lobby.
    if (lobby.ownerId === playerId) lobby.ownerId = lobby.players[0].id;
    return this.lobbyView(lobby);
  }

  // ----- Game -----

  stateFor(gameId: string, viewerId: string) {
    const game = this.getGame(gameId);
    if (!isMember(game, viewerId)) throw new ForbiddenException('You are not part of this game');
    return projectFor(game, viewerId);
  }

  /** Spectating is only for lobby members drafted as spectators; there is no open spectator access. */
  stateForSpectator(gameId: string): never {
    this.getGame(gameId);
    throw new ForbiddenException('Spectating is only available to lobby members');
  }

  submitBid(gameId: string, playerId: string, amount: number, actionId: string, expectedRevision: number): number {
    return this.applyAction(gameId, playerId, actionId, { type: 'bid', amount, expectedRevision }, (game) => {
      this.requireRevision(game, expectedRevision);
      placeBid(game, playerId, amount, Date.now());
    });
  }

  submitPass(gameId: string, playerId: string, actionId: string, expectedRevision: number): number {
    return this.applyAction(gameId, playerId, actionId, { type: 'pass', expectedRevision }, (game) => {
      this.requireRevision(game, expectedRevision);
      passLot(game, playerId, Date.now());
    });
  }

  /** Votes are simultaneous, so they are not checked against the revision. */
  submitVote(gameId: string, spectatorId: string, playerId: string, actionId: string): number {
    return this.applyAction(gameId, spectatorId, actionId, { type: 'vote', playerId }, (game) => {
      castVote(game, spectatorId, playerId, Date.now());
    });
  }

  status(gameId: string): { success: true; rejoinable: boolean; gameEnded: boolean } {
    const game = this.games.get(gameId);
    if (!game) return { success: true, rejoinable: false, gameEnded: true };
    return { success: true, rejoinable: game.phase !== 'COMPLETE', gameEnded: game.phase === 'COMPLETE' };
  }

  /**
   * A player leaving forfeits (the other player wins); a spectator leaving just drops out of the vote. Either way
   * they also leave the lobby. Repeats change nothing.
   */
  leave(gameId: string, viewerId: string) {
    const game = this.getGame(gameId);
    if (!isMember(game, viewerId)) throw new ForbiddenException('You are not part of this game');
    const lobby = this.lobbyForGame(gameId);
    if (lobby) this.leaveLobby(lobby.id, viewerId);
    if (game.spectators.some((spectator) => spectator.id === viewerId)) {
      if (removeSpectator(game, viewerId, Date.now())) this.changed(game, [{ playerId: viewerId, reason: 'ABANDON' }]);
      return { success: true, ended: game.phase === 'COMPLETE', gameEnded: game.phase === 'COMPLETE', redirectToLobby: true, data: { gameId, reason: 'ABANDON', outcome: 'left' } };
    }
    return this.abandon(gameId, viewerId, 'ABANDON', true);
  }

  /** Platform or player exit of a player: they forfeit. `playerInitiated` exits are reported to the platform. */
  abandon(gameId: string, playerId: string, reason: KickedPlayer['reason'], playerInitiated = false) {
    const game = this.getGame(gameId);
    if (!game.players.some((player) => player.id === playerId)) throw new ForbiddenException('Player is not part of this match');
    const forfeited = forfeit(game, playerId, Date.now());
    if (forfeited) {
      this.gameOver(game);
      this.changed(game, playerInitiated ? [{ playerId, reason }] : []);
    }
    return {
      success: true,
      ended: true,
      gameEnded: true,
      redirectToLobby: true,
      ...(game.winnerId ? { winnerId: game.winnerId } : {}),
      data: { gameId, reason, outcome: forfeited ? 'forfeited' : 'already-complete' },
    };
  }

  delete(gameId: string): void {
    const game = this.games.get(gameId);
    if (!game) return;
    this.games.delete(gameId);
    this.matchGames.delete(game.matchId);
    this.clearTimers(gameId);
    for (const key of this.actions.keys()) if (key.startsWith(`${gameId}:`)) this.actions.delete(key);
  }

  /** Runs on each new game, so memory stays bounded by recent traffic. */
  dropFinishedGames(now: number): void {
    for (const game of [...this.games.values()]) {
      if (game.endedAt !== undefined && now - game.endedAt > FINISHED_GAME_RETENTION_MS) this.delete(game.gameId);
    }
  }

  private createInstance(input: {
    matchId: number;
    players: { id: string; name: string; bot?: boolean }[];
    spectators?: { id: string; name: string }[];
    practiceMode?: boolean;
    turnTimeoutMs?: number;
    topicId?: string;
  }): string {
    if (this.shuttingDown) throw new ServiceUnavailableException('The game server is shutting down');
    this.dropFinishedGames(Date.now());
    const gameId = randomUUID();
    const game = createGame({ gameId, ...input, random: this.random });
    this.games.set(gameId, game);
    this.schedule(game);
    return gameId;
  }

  private requireRevision(game: GameState, expectedRevision: number): void {
    if (expectedRevision !== game.revision) throw new ConflictException('Stale game revision');
  }

  private applyAction(gameId: string, actorId: string, actionId: string, payload: object, transition: (game: GameState) => void): number {
    const game = this.getGame(gameId);
    if (!isMember(game, actorId)) throw new ForbiddenException('You are not part of this game');
    const key = `${gameId}:${actorId}:${actionId}`;
    const fingerprint = JSON.stringify(payload);
    const prior = this.actions.get(key);
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new ConflictException('Action ID was reused with a different command');
      return prior.revision;
    }
    try {
      transition(game);
    } catch (error) {
      this.throwRuleError(error);
    }
    this.actions.set(key, { fingerprint, revision: game.revision });
    if (game.phase === 'COMPLETE') this.gameOver(game);
    this.changed(game);
    return game.revision;
  }

  private changed(game: GameState, kicked: KickedPlayer[] = []): void {
    this.schedule(game);
    this.scheduleBot(game);
    for (const listener of this.changeListeners) listener(game.gameId, kicked);
  }

  private schedule(game: GameState): void {
    clearTimeout(this.timers.get(game.gameId));
    this.timers.delete(game.gameId);
    if (game.deadlineMs === undefined || this.shuttingDown) return;
    const timer = setTimeout(() => this.expire(game.gameId), Math.max(0, game.deadlineMs - Date.now()) + 25);
    timer.unref();
    this.timers.set(game.gameId, timer);
  }

  /** On the bot's turn, it moves after a short pause; a newer revision makes the pending move void. */
  private scheduleBot(game: GameState): void {
    clearTimeout(this.botTimers.get(game.gameId));
    this.botTimers.delete(game.gameId);
    const bot = game.players.find((player) => player.bot && player.id === game.turnId);
    if (!bot || game.phase !== 'BIDDING' || this.shuttingDown) return;
    const revision = game.revision;
    const delay = this.botDelayMs === 0 ? 0 : this.botDelayMs + this.random.int(BOT_JITTER_MS);
    const timer = setTimeout(() => {
      this.botTimers.delete(game.gameId);
      if (this.games.get(game.gameId) !== game || game.revision !== revision) return;
      const move = botMove(projectFor(game, bot.id), this.random);
      if (move.type === 'bid') placeBid(game, bot.id, move.amount, Date.now());
      else passLot(game, bot.id, Date.now());
      this.changed(game);
    }, delay);
    timer.unref();
    this.botTimers.set(game.gameId, timer);
  }

  /** Timer callback. expireTurn re-checks the deadline itself, so a stale or early timer changes nothing. */
  private expire(gameId: string): void {
    this.timers.delete(gameId);
    const game = this.games.get(gameId);
    if (!game) return;
    const revision = game.revision;
    expireTurn(game, Date.now());
    if (game.revision === revision) {
      this.schedule(game);
      return;
    }
    if (game.phase === 'COMPLETE') this.gameOver(game);
    this.changed(game);
  }

  /** A finished lobby game reopens its lobby, so the room can play again. */
  private gameOver(game: GameState): void {
    this.clearTimers(game.gameId);
    const lobby = this.lobbyForGame(game.gameId);
    if (!lobby || lobby.gameId !== game.gameId) return;
    lobby.status = 'WAITING';
    lobby.previousGameIds.push(game.gameId);
    delete lobby.gameId;
  }

  private clearTimers(gameId: string): void {
    clearTimeout(this.timers.get(gameId));
    clearTimeout(this.botTimers.get(gameId));
    this.timers.delete(gameId);
    this.botTimers.delete(gameId);
  }

  /** ElBat7a may set `turnTimeoutSeconds` (integer 10–300) and `topic` (a topic ID); any other key is rejected. */
  private parseGameConfig(config: Record<string, unknown>): { turnTimeoutMs: number; topicId?: string } {
    const unknownKeys = Object.keys(config).filter((key) => key !== 'turnTimeoutSeconds' && key !== 'topic');
    if (unknownKeys.length > 0) throw new ConflictException(`Unsupported Dream Bid configuration: ${unknownKeys.join(', ')}`);
    const { topic, turnTimeoutSeconds: seconds } = config;
    if (topic !== undefined && (typeof topic !== 'string' || !TOPIC_IDS.includes(topic))) {
      throw new BadRequestException(`topic must be one of: ${TOPIC_IDS.join(', ')}`);
    }
    const { min, max } = TURN_TIMEOUT_LIMITS_SECONDS;
    if (seconds !== undefined && (!Number.isInteger(seconds) || (seconds as number) < min || (seconds as number) > max)) {
      throw new BadRequestException(`turnTimeoutSeconds must be an integer from ${min} to ${max}`);
    }
    return {
      turnTimeoutMs: seconds === undefined ? DEFAULT_TURN_TIMEOUT_MS : (seconds as number) * 1000,
      ...(topic !== undefined ? { topicId: topic as string } : {}),
    };
  }

  private throwRuleError(error: unknown): never {
    if (error instanceof HttpException || !(error instanceof Error)) throw error;
    switch (error.message) {
      case 'INVALID_BID':
        throw new BadRequestException('Raise above the standing bid, within your money');
      case 'NOT_A_PLAYER':
        throw new ForbiddenException('Only the two players can bid');
      case 'NOT_BIDDING':
        throw new ConflictException('That lot is not open for bids');
      case 'NOT_YOUR_TURN':
        throw new ConflictException('It is not your turn');
      case 'MUST_OPEN':
        throw new ConflictException('You open this lot: bid at least 1 DT');
      case 'NOT_A_SPECTATOR':
        throw new ForbiddenException('Only spectators vote');
      case 'NOT_VOTING':
        throw new ConflictException('Voting is not open');
      case 'INVALID_VOTE':
        throw new BadRequestException('Vote for one of the two players');
      case 'ALREADY_VOTED':
        throw new ConflictException('You already voted');
      case 'GAME_OVER':
        throw new ConflictException('The game is over');
      default:
        throw error;
    }
  }

  private getGame(gameId: string): GameState {
    const game = this.games.get(gameId);
    if (!game) throw new NotFoundException('Game instance not found');
    return game;
  }

  private lobbyForGame(gameId: string): Lobby | undefined {
    for (const lobby of this.lobbies.values()) {
      if (lobby.gameId === gameId || lobby.previousGameIds.includes(gameId)) return lobby;
    }
    return undefined;
  }

  private getLobbyRecord(lobbyId: string): Lobby {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) throw new NotFoundException('Lobby not found');
    return lobby;
  }

  private lobbyView(lobby: Lobby) {
    return {
      id: lobby.id,
      ownerId: lobby.ownerId,
      maxPlayers: lobby.maxPlayers,
      isPrivate: lobby.passcode !== undefined,
      players: lobby.players.map((player) => ({ ...player })),
      status: lobby.status,
      ...(lobby.gameId ? { gameId: lobby.gameId } : {}),
    };
  }
}
