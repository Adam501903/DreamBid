import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { BadRequestException, HttpException, HttpStatus, Logger, UnauthorizedException } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { AuthService } from '../auth/auth.service';
import { getCorsOrigins } from '../config/cors';
import { RateLimiter } from '../common/rate-limiter';
import { GameService, KickedPlayer } from './game.service';

interface ClientSocket extends Socket {
  data: { playerId?: string; joinedGameId?: string };
}

/** Every rejected request is acknowledged with this, so clients never wait on a reply that will not come. */
interface FailureAck {
  success: false;
  code: string;
  message: string;
  actionId?: string;
}

const ERROR_CODES: Record<number, string> = {
  400: 'INVALID_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  429: 'RATE_LIMITED',
  503: 'UNAVAILABLE',
};

// Commands are a few hundred bytes; refuse anything far larger before it is parsed.
const MAX_SOCKET_PAYLOAD_BYTES = 16 * 1024;
const ACTION_ID = /^[A-Za-z0-9_-]{8,80}$/;

@WebSocketGateway({ cors: { origin: getCorsOrigins() }, maxHttpBufferSize: MAX_SOCKET_PAYLOAD_BYTES })
export class GameGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  private readonly logger = new Logger(GameGateway.name);
  /** `gameId:playerId` of players whose last socket for that game disconnected without leaving. */
  private readonly offline = new Set<string>();
  // Per socket. Joins are limited separately from moves (guide §6); real play stays far below both.
  private readonly joinLimiter = new RateLimiter(10, 60_000);
  private readonly commandLimiter = new RateLimiter(40, 10_000);

  constructor(private readonly auth: AuthService, private readonly games: GameService) {}

  afterInit(server: Server): void {
    server.use((client, next) => {
      const token = client.handshake.auth?.token;
      if (typeof token !== 'string') {
        next(new Error('Unauthorized'));
        return;
      }
      void this.auth.verifyToken(token).then(
        (playerId) => {
          client.data.playerId = playerId;
          next();
        },
        () => next(new Error('Unauthorized')),
      );
    });
    this.games.onGameChanged((gameId, kicked) => this.broadcast(gameId, kicked));
  }

  handleDisconnect(client: ClientSocket): void {
    this.joinLimiter.forget(client.id);
    this.commandLimiter.forget(client.id);
    const { playerId, joinedGameId: gameId } = client.data;
    if (!playerId || !gameId) return;
    // Another tab of the same player still in the game keeps them online.
    if (this.roomSockets(gameId).some((socket) => socket.data.playerId === playerId)) return;
    this.offline.add(`${gameId}:${playerId}`);
    this.server.to(this.room(gameId)).emit('player-disconnected', { playerId });
  }

  @SubscribeMessage('join-game')
  joinGame(@ConnectedSocket() client: ClientSocket, @MessageBody() body: unknown) {
    try {
      this.limit(this.joinLimiter, client);
      const join = this.validateJoin(body);
      const playerId = client.data.playerId;
      if (!playerId || join.playerId !== playerId) throw new UnauthorizedException('Socket identity mismatch');
      const snapshot = this.games.stateFor(join.gameId, playerId);
      if (client.data.joinedGameId && client.data.joinedGameId !== join.gameId) void client.leave(this.room(client.data.joinedGameId));
      client.data.joinedGameId = join.gameId;
      void client.join(this.room(join.gameId));
      if (this.offline.delete(`${join.gameId}:${playerId}`)) {
        this.server.to(this.room(join.gameId)).emit('player-reconnected', { playerId });
      }
      const offlinePlayerIds = snapshot.players.map((player) => player.id).filter((id) => this.offline.has(`${join.gameId}:${id}`));
      return { ...snapshot, offlinePlayerIds };
    } catch (error) {
      return this.fail(error);
    }
  }

  @SubscribeMessage('reconnect-game')
  reconnectGame(@ConnectedSocket() client: ClientSocket, @MessageBody() body: unknown) {
    return this.joinGame(client, body);
  }

  /** A player leaving forfeits the match; a spectator leaving drops out of the vote. */
  @SubscribeMessage('leave-game')
  leaveGame(@ConnectedSocket() client: ClientSocket, @MessageBody() body: unknown) {
    try {
      this.limit(this.commandLimiter, client);
      const playerId = this.requirePlayer(client);
      const gameId = this.requireGame(client);
      if (!this.isObject(body) || body.gameId !== gameId) throw new BadRequestException('Leave request is invalid');
      return this.games.leave(gameId, playerId);
    } catch (error) {
      return this.fail(error);
    }
  }

  @SubscribeMessage('place-bid')
  placeBid(@ConnectedSocket() client: ClientSocket, @MessageBody() body: unknown) {
    return this.command(client, body, (command) => {
      const { amount } = command;
      if (!Number.isInteger(amount) || (amount as number) < 0 || (amount as number) > 1000) throw new BadRequestException('Bid amount is invalid');
      return this.games.submitBid(this.requireGame(client), this.requirePlayer(client), amount as number, command.actionId as string, this.revisionOf(command));
    });
  }

  @SubscribeMessage('pass-lot')
  passLot(@ConnectedSocket() client: ClientSocket, @MessageBody() body: unknown) {
    return this.command(client, body, (command) =>
      this.games.submitPass(this.requireGame(client), this.requirePlayer(client), command.actionId as string, this.revisionOf(command)));
  }

  @SubscribeMessage('cast-vote')
  castVote(@ConnectedSocket() client: ClientSocket, @MessageBody() body: unknown) {
    return this.command(client, body, (command) => {
      if (typeof command.playerId !== 'string' || command.playerId.length > 128) throw new BadRequestException('Vote is invalid');
      return this.games.submitVote(this.requireGame(client), this.requirePlayer(client), command.playerId, command.actionId as string);
    });
  }

  /** Validates the envelope and runs a game command. Snapshots are pushed by the change listener. */
  private command(client: ClientSocket, body: unknown, run: (command: Record<string, unknown>) => number) {
    const actionId = this.isObject(body) && typeof body.actionId === 'string' ? body.actionId : undefined;
    try {
      this.limit(this.commandLimiter, client);
      if (!this.isObject(body)) throw new BadRequestException('Command must be an object');
      if (typeof actionId !== 'string' || !ACTION_ID.test(actionId)) throw new BadRequestException('Command envelope is invalid');
      const revision = run(body);
      client.emit('action-accepted', { actionId, revision });
      return { success: true, actionId, revision };
    } catch (error) {
      const failure = this.fail(error, actionId);
      client.emit('move-error', { code: failure.code, message: failure.message, actionId: failure.actionId });
      return failure;
    }
  }

  private revisionOf(command: Record<string, unknown>): number {
    const revision = command.expectedRevision;
    if (!Number.isSafeInteger(revision) || (revision as number) < 0) throw new BadRequestException('Command envelope is invalid');
    return revision as number;
  }

  /** Pushes each player their own snapshot; a player who left is told and removed from the room first. */
  private broadcast(gameId: string, kicked: KickedPlayer[]): void {
    for (const socket of this.roomSockets(gameId)) {
      const playerId = socket.data.playerId;
      if (!playerId) continue;
      const kick = kicked.find((entry) => entry.playerId === playerId);
      if (kick) {
        void socket.leave(this.room(gameId));
        socket.data.joinedGameId = undefined;
        socket.emit('player-exited', { playerId, reason: kick.reason });
        continue;
      }
      try {
        const snapshot = this.games.stateFor(gameId, playerId);
        socket.emit('game-state-sync', snapshot);
        if (snapshot.gameOver) socket.emit('game-ended', snapshot);
      } catch (error) {
        socket.emit('error', this.fail(error));
      }
    }
    for (const { playerId } of kicked) this.offline.delete(`${gameId}:${playerId}`);
  }

  private limit(limiter: RateLimiter, client: ClientSocket): void {
    if (!limiter.allow(client.id)) throw new HttpException('Too many requests; slow down', HttpStatus.TOO_MANY_REQUESTS);
  }

  private room(gameId: string): string {
    return `game:${gameId}`;
  }

  private roomSockets(gameId: string): ClientSocket[] {
    const ids = this.server.sockets.adapter.rooms.get(this.room(gameId)) ?? new Set<string>();
    return [...ids].map((id) => this.server.sockets.sockets.get(id)).filter((socket): socket is ClientSocket => socket !== undefined);
  }

  /** Maps an error to a safe, stable acknowledgement. Unexpected errors are logged and never echoed. */
  private fail(error: unknown, actionId?: string): FailureAck {
    if (error instanceof HttpException) {
      const code = error.message === 'Stale game revision' ? 'STALE_REVISION' : ERROR_CODES[error.getStatus()] ?? 'ERROR';
      return { success: false, code, message: error.message, ...(actionId ? { actionId } : {}) };
    }
    this.logger.error(error instanceof Error ? error.stack ?? error.message : String(error));
    return { success: false, code: 'INTERNAL', message: 'Unexpected server error', ...(actionId ? { actionId } : {}) };
  }

  private isObject(body: unknown): body is Record<string, unknown> {
    return typeof body === 'object' && body !== null && !Array.isArray(body);
  }

  private requirePlayer(client: ClientSocket): string {
    if (!client.data.playerId) throw new UnauthorizedException('Socket is not authenticated');
    return client.data.playerId;
  }

  private requireGame(client: ClientSocket): string {
    if (!client.data.joinedGameId) throw new UnauthorizedException('Join a game first');
    return client.data.joinedGameId;
  }

  private validateJoin(body: unknown): { gameId: string; playerId: string } {
    if (!this.isObject(body)) throw new BadRequestException('Join request must be an object');
    const { gameId, playerId } = body;
    if (
      typeof gameId !== 'string' || gameId.length < 1 || gameId.length > 80 ||
      typeof playerId !== 'string' || playerId.length < 1 || playerId.length > 128
    ) {
      throw new BadRequestException('Join request is invalid');
    }
    return { gameId, playerId };
  }
}
