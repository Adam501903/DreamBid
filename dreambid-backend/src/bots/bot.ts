import { GameView, RandomSource } from '../domain/dreambid';
import { topicById } from '../domain/topics';

export type BotMove = { type: 'bid'; amount: number } | { type: 'pass' };

/**
 * Decides from the bot's own player view only: that view never holds upcoming lots, so the bot cannot plan
 * around them. Besides it, the bot knows the topic catalog's value for the item on offer (as a seasoned player
 * would), never the auction order.
 */
export function botMove(view: GameView, random: RandomSource): BotMove {
  const self = view.self;
  if (self?.role !== 'player' || !self.canBid) throw new Error('NOT_BOT_TURN');
  const lot = view.lots[view.currentLot];
  const me = view.players.find((player) => player.id === self.playerId)!;
  const value = Math.abs(topicById(view.topic.id).items.find((item) => item.id === lot.itemId)!.points);
  const lotsLeft = view.lotCount - view.currentLot;
  const noise = random.int(3) - 1;
  // Spend more freely on good items while lots remain; dodging a bad item is worth a bit less than its penalty.
  let limit = lot.kind === 'good' ? Math.round(value * (lotsLeft > 3 ? 1.1 : 1.3)) + noise : Math.round(value * 0.7) + noise;
  // One slot left: only a strong item is worth it.
  if (lot.kind === 'good' && me.itemIds.length === view.maxItems - 1 && value < 7) limit = Math.min(limit, 2);
  limit = Math.max(0, Math.min(limit, self.maxBid));
  // The opener has to bid; it opens at the minimum when the item isn't worth more.
  if (self.minBid > limit) return self.canPass ? { type: 'pass' } : { type: 'bid', amount: self.minBid };
  const standing = lot.bids.some((bid) => bid.amount !== undefined);
  const amount = standing ? self.minBid + random.int(2) : Math.round(limit / 2);
  return { type: 'bid', amount: Math.max(self.minBid, Math.min(amount, limit)) };
}
