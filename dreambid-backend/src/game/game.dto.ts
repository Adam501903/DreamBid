import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class InitializePlayerDto {
  @IsString()
  @Length(1, 128)
  id!: string;

  @IsString()
  @Length(1, 48)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(1, 128)
  avatar?: string;

  @IsOptional()
  @IsBoolean()
  isBot?: boolean;
}

export class InitializeGameDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  matchId!: number;

  // Platform matches are strictly 1v1.
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => InitializePlayerDto)
  players!: InitializePlayerDto[];

  @IsOptional()
  @IsBoolean()
  allowSpectating?: boolean;

  @IsOptional()
  @Matches(/^\d{1,20}$/)
  idempotencyKey?: string;

  @IsOptional()
  @IsObject()
  gameConfig?: Record<string, unknown>;
}

const ACTION_ID = /^[A-Za-z0-9_-]+$/;

export class CreateLobbyDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  playerId!: string;

  @IsString()
  @Length(1, 48)
  name!: string;

  /** 2 players plus up to 4 spectators. */
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(6)
  maxPlayers!: number;

  @IsOptional()
  @IsBoolean()
  isPrivate?: boolean;
}

export class JoinLobbyDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  playerId!: string;

  @IsString()
  @Length(1, 48)
  name!: string;

  @IsOptional()
  @Matches(/^\d{4}$/)
  passcode?: string;
}

export class LobbyPlayerDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,128}$/)
  playerId!: string;
}

export class BidDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  amount!: number;

  @IsString()
  @Length(8, 80)
  @Matches(ACTION_ID)
  actionId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedRevision!: number;
}

export class PassDto {
  @IsString()
  @Length(8, 80)
  @Matches(ACTION_ID)
  actionId!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  expectedRevision!: number;
}

export class VoteDto {
  @IsString()
  @Length(1, 128)
  playerId!: string;

  @IsString()
  @Length(8, 80)
  @Matches(ACTION_ID)
  actionId!: string;
}

export class AbandonDto {
  @IsString()
  @Length(1, 128)
  playerId!: string;

  @IsString()
  @IsIn(['ABANDON', 'AFK_KICK', 'DISCONNECT'])
  reason!: 'ABANDON' | 'AFK_KICK' | 'DISCONNECT';
}
