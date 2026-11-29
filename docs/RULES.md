# Cash Collect Proto — Game Rules

The rules the shared math engine implements. All numeric data lives in
`math/CashCollect.xlsm`; this document describes how that data is used.
Table and setting names in `code` are the workbook's headers. All amounts
are in credits (cr).

## 1. Layout and wager

- 5 reels × 3 rows, 25 fixed paylines (`Lines`; row 0 is the top).
- Fixed bet: **80 cr** per spin (`Setting: Bet`). Denomination **1¢** per
  credit (`Setting: Denomination Cents`). The game shows jackpot meters,
  balance, bet and wins in dollars; gem and coin values stay in credits.
- Each winning line pays its `Pays` value in credits.

## 2. Symbols

| Symbol | Role |
|---|---|
| M1–M4 | High pays |
| F1–F5 | Low pays |
| WW | Wild. Reels 2–5. Substitutes for M1–M4 and F1–F5 only. No pay of its own. |
| CL | Collector. **Reel 1 only.** No pay of its own. |
| MB | Gem. All five reels. Carries a colour and a value. |

There are no scatters and no free games.

## 3. Base game spin

1. A stop is chosen uniformly on each reel (`Reel1`–`Reel5`); each reel shows
   that stop and the next 2 positions, wrapping.
2. **Line wins:** each line pays its highest left-to-right 3, 4 or 5 of a
   kind, with WW substituting. All line wins are added.
3. **Gems:** every MB that lands draws, at once:
   - a **colour** from `Gem Color` (Green 10, Blue 10, Red 10, Tri 1);
   - a **value** from `MBPay Base`: a credit amount or a jackpot (Mini,
     Minor, Maxi, Major or Grand).
   Gems pay nothing unless Cash Collect triggers.
4. **Pots.** There are three pots, one per colour. A Tri gem counts as all
   three colours. Pots carry nothing from one spin to the next.

   | Pot | Colour | Modifier |
   |---|---|---|
   | Spins | Green | More Spins (§5.1) |
   | Doubles | Blue | Doubles (§5.2) |
   | Throw | Red | Snow Throw (§5.3) |

5. **Pot pops** (for each pot, using the gems of its colour, Tri included):
   - **CL on reel 1:** every pot with at least one gem of its colour pops.
   - **No CL:** every pot with at least one gem of its colour draws once
     on `Pot Trigger` for its gem count N (Yes weight : No weight). The
     table is shared by the three pots.
6. If any pot pops, **Cash Collect** starts with those pots' modifiers on.
   A CL with no gems does nothing.
7. **Progressive contribution:** every spin adds 0.7% of the bet to the Major
   meter and 0.2% to the Grand meter.

## 4. Cash Collect bonus

### 4.1 Grid, collector and start

- A **5 × 5** grid (row 0 at the top). The base game's 3 rows map to the
  **bottom three rows** (rows 2–4).
- The **collector** is a square box, starting at **2 × 2** at a random
  position on the grid.
- The gems from the triggering spin are placed on the grid at their reel
  positions and keep their values. The collector then collects them (§4.3)
  before the first spin.
- **Spins:** the counter starts at `Setting: CC Start Spins` (5).

### 4.2 Each spin

The player starts each spin by pressing SPIN.

1. Every one of the 25 cells takes a uniform random stop on the bonus strip
   for the collector's **current size**: `CC Strip 2x2`, `CC Strip 3x3`,
   `CC Strip 4x4` or `CC Strip 5x5`. A strip holds:
   - **MB1:** a gem. Value from `MBPay Bonus` (credits, Mini, Minor or Maxi;
     never Major or Grand).
   - **MB2:** a coin. Value from `Coin Pay` (credits only).
   - **BL:** a blank.
2. Modifiers apply to what landed (§5).
3. **Coins inside the collector** are collected. **Coins outside it** are
   lost: they are shown dimmed from the moment the cells stop.
4. **Gems anywhere** are collected: the collector moves to each one (§4.3).
5. The counter goes down by 1. The bonus ends when it reaches 0, and the
   total collected is paid.

The counter never resets when something lands.

### 4.3 Collector movement and growth

- The collector visits gems nearest first. For each gem it moves the
  shortest distance that brings the gem inside the box (each axis
  separately), and collects it. Where it ends up is where it waits for the
  next spin, so it decides which coins count next time.
- Each collected gem adds 1 to the **power-up bar** (a double gem adds 2).
  When the bar reaches a `CC Power Up` threshold, the collector grows at
  once (kept inside the grid) and spins are added:

  | Gems (total) | Collector | Spins added |
  |---|---|---|
  | 5 | 3 × 3 | +3 |
  | 9 | 4 × 4 | +2 |
  | 12 | 5 × 5 | +1 |

- At 5 × 5 the collector covers the whole grid.

### 4.4 Jackpots

- A jackpot on a gem is paid at the meter's value when the gem is
  collected; a progressive meter then resets.
- **Grand and Major** can come only from base game gems (`MBPay Base`).
- Coins never carry jackpots.

## 5. Pot modifiers

All popped modifiers apply together.

### 5.1 More Spins (Green)

Each coin that lands draws on `Spin Coin` (Yes : No). On Yes, it is a
**spin coin**: it carries spins instead of credits, drawn from `Spin Coin
Award` (+1, +2 or +3). Collected inside the collector, it adds those spins.

### 5.2 Doubles (Blue)

Each gem and each coin that lands draws on `Double Chance` (its row for
Gem or Coin, Yes : No). On Yes it **splits**: it holds two prizes, each drawn
separately. A double gem counts 2 on the power-up bar. A double coin with
More Spins on draws Spin Coin for each half.

### 5.3 Snow Throw (Red)

Each spin, after the cells land, the thrower appears with chance `Throw
Chance` (Yes : No; 1 in 3 on average). The number of snowballs comes from
`Throw Count`. Each snowball lands on a random blank cell and becomes a gem
(value from `MBPay Bonus`, and it can split under Doubles). If there are
fewer blank cells than snowballs, the extra snowballs are not thrown.

## 6. Jackpots

| Jackpot | Type | Value |
|---|---|---|
| Mini | Static | $10 |
| Minor | Static | $25 |
| Maxi | Static | $100 |
| Major | Progressive | resets at $1,000, +0.7% of bet |
| Grand | Progressive | resets at $10,000, +0.2% of bet |
