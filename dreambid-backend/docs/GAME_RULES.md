# Dream Bid rules

- **Game slug and display name:** `dreambid`, "Dream Bid".
- **Source:** original game. Two players bid a budget to build the best version of a dream (a house, car, island…); spectators judge.
- **People:** exactly 2 players. Dev lobbies hold 2–6 people: when the host starts, 2 are drafted at random to play and the others (up to 4) spectate and vote. A host who starts alone plays the bot. Platform matches (`initialize`) are exactly 2 players with no spectators.
- **Inventory:** 20 topics (`src/domain/topics.ts`): house, car, island, party, school, trip, restaurant, spaceship, team, phone, castle, garden, city, pizza, pet, hero, bedroom, concert, pirate, farm. Each has a base ("an average house") and 8 items: 6 upgrades (4–10 points) and 2 disasters (−6/−7).
- **Setup:** topic from `gameConfig.topic` or random. The server shuffles the 8 items into a secret auction order. Each player starts with 20 DT, no items, the same base.
- **Surprise:** nobody sees an item before it comes up for auction. Item points and scores stay hidden until the end; players see only "upgrade" or "disaster".
- **Open auction (one lot at a time):** players alternate opening lots (seat 1 opens lots 1, 3, 5, 7). On your turn you either
  - **bid**: open at 1 DT or more, or raise above the standing bid, up to your money; the bid is shown to the other player, whose turn it becomes; or
  - **pass**: concede the lot at the standing bid (0 if nobody bid).
  - **Upgrade:** the other player (the standing bidder) gets it and pays their bid.
  - **Disaster:** the standing bidder pays their bid to dodge it; the passer takes the disaster.
- **Item cap:** at most 4 items each. Once one player has 4, the remaining lots go to the other player for free, shown one at a time (2 s each).
- **Deadlines:** 20 s per turn by default (`gameConfig.turnTimeoutSeconds`, 10–300); the first turn adds 30 s grace. A player who times out passes. Each resolved lot is shown for 3 s. Voting lasts 30 s.
- **Disconnects:** never forfeit; the game continues (timeouts pass) and the player can rejoin.
- **End and winner:** after the 8th lot, if there are spectators they each cast one vote for the better dream. Most votes wins. Equal votes (including nobody voting) → higher score wins; score = item points only (money left over counts for nothing). No spectators → score decides. Equal scores → draw. The end screen reveals the winner after a drumroll, then all points.
- **Leaving:** a player who leaves forfeits (the other wins). A spectator who leaves just loses their vote. A finished game accepts nothing.
- **Bot:** decides only from its player view (which never contains upcoming lots) plus the catalog value of the item on offer. It never knows the auction order.
- **Configuration:** `gameConfig: { topic?, turnTimeoutSeconds? }`; other keys → 409, bad values → 400.

## Worked sequences

1. **Upgrade.** Lot "Large swimming pool". Alice opens at 3, Bob raises to 5, Alice passes. Bob owns the pool and has 15 DT.
2. **Disaster.** Lot "Landfill next door". Bob opens at 2 to dodge it; Alice passes. Bob pays 2, Alice takes the landfill.
3. **Free pass.** Alice opens a disaster lot by passing at once: she takes it, nobody pays.
4. **Cap.** Alice owns 4 items after lot 5. Lots 6, 7, 8 go to Bob, one at a time.
5. **Vote.** 3 spectators vote 2–1 for Bob, who wins even with fewer points. With a 1–1 vote, points decide.

## Invariants (tested)

Every lot ends with exactly one owner; nobody exceeds 4 items; money never goes negative; upcoming lots, points and scores never appear in a view before the end; a completed game accepts nothing.
