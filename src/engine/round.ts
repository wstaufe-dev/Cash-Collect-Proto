/**
 * The round transaction: one spin and the Cash Collect bonus it may lead to.
 *
 * playRound() takes the wager, plays the base spin and any bonus to
 * completion, and returns the ordered events and the total win.
 * settleRound() later credits that win. Both the playable game and the
 * simulator go through these two calls only.
 */
import {
  CC_COIN, CC_GEM, POT_DOUBLES, POT_SPINS, POT_THROW, POTS, TRI,
  type Chance, type GameConfig, type Prize,
} from './config.ts';
import { evaluateLines, windowFor } from './evaluate.ts';
import type {
  CcCollect, CcItem, CcMove, Frame, GameEvent, GemLanding, RoundResult, SpinEvent, WinBreakdown,
} from './events.ts';
import { randInt, type RandomSource } from './rng.ts';
import { jackpotValue, type EngineState } from './state.ts';

export class SettlementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettlementError';
  }
}

/** Optional preconditions for test and demo tools. */
export interface RoundOptions {
  /** Base game reel stops to use instead of drawing them. */
  forceBaseStops?: number[];
  /**
   * Demo only: start Cash Collect with exactly these pots, whatever the base
   * spin shows. The bonus itself then plays by the normal rules.
   */
  forcePots?: boolean[];
}

interface Ctx {
  cfg: GameConfig;
  state: EngineState;
  src: RandomSource;
  events: GameEvent[];
  breakdown: WinBreakdown;
  jackpotWins: { jackpot: number; amount: number }[];
}

const draw = (src: RandomSource, c: Chance) => c.yes > 0 && randInt(src, c.total) < c.yes;

export function playRound(cfg: GameConfig, state: EngineState, src: RandomSource, opts: RoundOptions = {}): RoundResult {
  if (state.pendingRound !== null) throw new SettlementError(`Round ${state.pendingRound} has not been settled`);
  if (state.credits < cfg.bet) throw new SettlementError(`Insufficient credits: ${state.credits} < bet ${cfg.bet}`);
  if (opts.forcePots && (opts.forcePots.length !== POTS.length || !opts.forcePots.some(Boolean)))
    throw new RangeError('forcePots needs one flag per pot, at least one true');

  const roundId = state.roundsStarted++;
  state.pendingRound = roundId;
  state.credits -= cfg.bet;
  cfg.jackpots.forEach((j, i) => { if (j.progressive) state.meters[i] += j.incrementCenti; });
  const metersAtStart = state.meters.slice();

  const ctx: Ctx = {
    cfg, state, src, events: [], jackpotWins: [],
    breakdown: { baseLines: 0, ccGemCredits: 0, ccCoinCredits: 0, jackpots: cfg.jackpots.map(() => 0) },
  };

  const base = baseSpin(ctx, opts.forceBaseStops);
  ctx.breakdown.baseLines = base.lineTotal;
  let totalWin = base.lineTotal;
  if (opts.forcePots) base.pots = opts.forcePots.slice();
  if (base.pots.some(Boolean)) totalWin += cashCollect(ctx, base.pots, base.gems);
  ctx.events.push({ type: 'roundEnd', totalWin });

  return {
    roundId, bet: cfg.bet, metersAtStart, events: ctx.events, breakdown: ctx.breakdown,
    totalWin, metersAfter: state.meters.slice(), jackpotWins: ctx.jackpotWins,
  };
}

/** Credits a played round's win. Rejects results that are stale or already settled. */
export function settleRound(state: EngineState, result: RoundResult): void {
  if (state.pendingRound !== result.roundId)
    throw new SettlementError(`Round ${result.roundId} is not awaiting settlement (pending: ${state.pendingRound})`);
  state.credits += result.totalWin;
  state.pendingRound = null;
}

function baseSpin(ctx: Ctx, forcedStops?: number[]): SpinEvent {
  const { cfg, src } = ctx;
  const strips = cfg.baseReels;
  let stops: number[];
  if (forcedStops) {
    if (forcedStops.length !== cfg.reels || forcedStops.some((s, r) => !Number.isInteger(s) || s < 0 || s >= strips[r].length))
      throw new RangeError(`Forced stops ${JSON.stringify(forcedStops)} are out of range`);
    stops = forcedStops.slice();
  } else {
    stops = strips.map((s) => randInt(src, s.length));
  }
  const grid = windowFor(cfg, strips, stops);
  const lineWins = evaluateLines(cfg, grid);
  let lineTotal = 0;
  for (const w of lineWins) lineTotal += w.pay;

  // Every gem gets its colour and value as it lands, so they can be shown at once.
  const gems: GemLanding[] = [];
  grid.forEach((s, cell) => {
    if (s === cfg.gem) gems.push({ cell, color: cfg.gemColor.pick(src), prize: cfg.mbBase.pick(src) });
  });
  let collectorLanded = false;
  for (let row = 0; row < cfg.rows; row++) if (grid[row] === cfg.collector) collectorLanded = true;

  const potGems = POTS.map((_, p) => gems.filter((g) => g.color === p || g.color === TRI).length);
  const potDraws: (boolean | null)[] = POTS.map(() => null);
  const pots = potGems.map((n, p) => {
    if (n === 0) return false;
    if (collectorLanded) return true;
    potDraws[p] = draw(src, cfg.potTrigger[n]);
    return potDraws[p]!;
  });

  const event: SpinEvent = { type: 'spin', stops, grid, lineWins, lineTotal, gems, collectorLanded, potGems, potDraws, pots };
  ctx.events.push(event);
  return event;
}

/** Plays Cash Collect to completion. Returns its total award. */
function cashCollect(ctx: Ctx, pots: boolean[], triggerGems: GemLanding[]): number {
  const { cfg, src } = ctx;
  const N = cfg.ccSize;
  const rowOffset = N - cfg.rows; // base rows map to the bottom rows
  let nextId = 0;
  let total = 0;
  let gemCredits = 0;
  let coinCredits = 0;
  let jackpotTotal = 0;
  let gemsCollected = 0;
  let bar = 0;
  let powerUp = 0; // index of the next power-up
  let size = cfg.ccStartSize;
  let frame: Frame = { x: randInt(src, N - size + 1), y: randInt(src, N - size + 1), size };

  const colOf = (cell: number) => Math.floor(cell / N);
  const rowOf = (cell: number) => cell % N;
  const inside = (f: Frame, cell: number) => {
    const c = colOf(cell), r = rowOf(cell);
    return c >= f.x && c < f.x + f.size && r >= f.y && r < f.y + f.size;
  };
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  /** The nearest frame position (same size) that contains the cell. */
  const reach = (f: Frame, cell: number): Frame => ({
    x: clamp(f.x, colOf(cell) - f.size + 1, colOf(cell)),
    y: clamp(f.y, rowOf(cell) - f.size + 1, rowOf(cell)),
    size: f.size,
  });

  const collect = (item: CcItem): CcCollect => {
    let spins = 0;
    const amounts = item.prizes.map((p) => {
      if (p.kind === 'credits') {
        if (item.kind === 'gem') gemCredits += p.credits;
        else coinCredits += p.credits;
        return p.credits;
      }
      if (p.kind === 'jackpot') {
        const a = awardJackpot(ctx, p.jackpot);
        jackpotTotal += a;
        return a;
      }
      spins += p.spins;
      return 0;
    });
    for (const a of amounts) total += a;
    return { id: item.id, cell: item.cell, amounts, spins };
  };

  /** The collector visits every gem, nearest first, growing at power-ups. Returns its moves and spins added. */
  const gather = (gems: CcItem[]): { moves: CcMove[]; spinsAdded: number } => {
    const moves: CcMove[] = [];
    let spinsAdded = 0;
    let remaining = gems.slice();
    while (remaining.length > 0) {
      let best = remaining[0];
      let bestDist = Infinity;
      for (const g of remaining) {
        const t = reach(frame, g.cell);
        const d = Math.max(Math.abs(t.x - frame.x), Math.abs(t.y - frame.y));
        if (d < bestDist || (d === bestDist && g.cell < best.cell)) { best = g; bestDist = d; }
      }
      frame = reach(frame, best.cell);
      const taken = remaining.filter((g) => inside(frame, g.cell));
      remaining = remaining.filter((g) => !inside(frame, g.cell));
      const collected = taken.map((g) => {
        bar += g.prizes.length;
        gemsCollected += g.prizes.length;
        return collect(g);
      });
      const moveFrame = { ...frame };
      let grow: CcMove['grow'] = null;
      let added = 0;
      while (powerUp < cfg.powerUps.length && bar >= cfg.powerUps[powerUp].gems) {
        const p = cfg.powerUps[powerUp++];
        size = p.size;
        added += p.spins;
        frame = { x: Math.min(frame.x, N - size), y: Math.min(frame.y, N - size), size };
      }
      if (added > 0 || frame.size !== moveFrame.size) grow = { frame: { ...frame }, spinsAdded: added };
      spinsAdded += added;
      moves.push({ frame: moveFrame, collected, bar, grow });
    }
    return { moves, spinsAdded };
  };

  /** Prizes for a landed gem or coin: one, or two if Doubles splits it. */
  const prizesFor = (kind: 'gem' | 'coin'): Prize[] => {
    const n = pots[POT_DOUBLES] && draw(src, kind === 'gem' ? cfg.doubleGem : cfg.doubleCoin) ? 2 : 1;
    return Array.from({ length: n }, () => {
      if (kind === 'gem') return cfg.mbBonus.pick(src);
      return pots[POT_SPINS] && draw(src, cfg.spinCoin) ? cfg.spinCoinAward.pick(src) : cfg.coinPay.pick(src);
    });
  };

  // Start: the trigger gems land on the bottom rows and are collected.
  const startFrame = { ...frame };
  const items: CcItem[] = triggerGems.map((g) => ({
    id: nextId++,
    cell: Math.floor(g.cell / cfg.rows) * N + (g.cell % cfg.rows) + rowOffset,
    kind: 'gem', prizes: [g.prize], color: g.color, source: 'trigger',
  }));
  const start = gather(items);
  let spinsLeft = cfg.ccStartSpins + start.spinsAdded;
  ctx.events.push({
    type: 'ccStart', pots: pots.slice(), frame: startFrame, items, moves: start.moves, spinsLeft, total,
    meters: ctx.state.meters.slice(),
  });

  let spin = 0;
  while (spinsLeft > 0) {
    spinsLeft--;
    spin++;
    const stripSize = size;
    const strip = cfg.ccStrips[size];
    const landed: CcItem[] = [];
    const blanks: number[] = [];
    const stops: number[] = [];
    for (let cell = 0; cell < N * N; cell++) {
      const stop = randInt(src, strip.length);
      stops.push(stop);
      const sym = strip[stop];
      if (sym === CC_GEM) landed.push({ id: nextId++, cell, kind: 'gem', prizes: prizesFor('gem'), source: 'strip' });
      else if (sym === CC_COIN) landed.push({ id: nextId++, cell, kind: 'coin', prizes: prizesFor('coin'), source: 'strip' });
      else blanks.push(cell);
    }

    // Snow Throw: snowballs land on random blank cells and become gems.
    const thrown: CcItem[] = [];
    const throwFired = pots[POT_THROW] && draw(src, cfg.throwChance);
    if (throwFired) {
      const k = Math.min(cfg.throwCount.pick(src), blanks.length);
      for (let i = 0; i < k; i++) {
        const j = i + randInt(src, blanks.length - i);
        [blanks[i], blanks[j]] = [blanks[j], blanks[i]];
        thrown.push({ id: nextId++, cell: blanks[i], kind: 'gem', prizes: prizesFor('gem'), source: 'throw' });
      }
      thrown.sort((a, b) => a.cell - b.cell);
    }

    // Coins count only inside the collector where it stands now.
    const stopFrame = { ...frame };
    const coins = landed.filter((i) => i.kind === 'coin');
    const coinsCollected = coins.filter((c) => inside(stopFrame, c.cell)).map(collect);
    const coinsLost = coins.filter((c) => !inside(stopFrame, c.cell)).map((c) => c.id);
    let spinsAdded = 0;
    for (const c of coinsCollected) spinsAdded += c.spins;

    // Gems anywhere are collected.
    const g = gather([...landed.filter((i) => i.kind === 'gem'), ...thrown]);
    spinsAdded += g.spinsAdded;
    spinsLeft += spinsAdded;

    ctx.events.push({
      type: 'ccSpin', spin, stripSize, stops, frame: stopFrame, landed, thrown, throwFired, coinsCollected, coinsLost,
      moves: g.moves, spinsAdded, spinsLeft, total, meters: ctx.state.meters.slice(),
    });
  }

  ctx.breakdown.ccGemCredits += gemCredits;
  ctx.breakdown.ccCoinCredits += coinCredits;
  ctx.events.push({
    type: 'ccEnd', pots: pots.slice(), spinsPlayed: spin, finalSize: size, gemsCollected, gemCredits, coinCredits,
    jackpotTotal, total, meters: ctx.state.meters.slice(),
  });
  return total;
}

/** Pays a jackpot at its current value and resets its meter. */
function awardJackpot(ctx: Ctx, jackpot: number): number {
  const j = ctx.cfg.jackpots[jackpot];
  const amount = jackpotValue(ctx.state, jackpot);
  if (j.progressive) ctx.state.meters[jackpot] = j.resetCenti;
  ctx.breakdown.jackpots[jackpot] += amount;
  ctx.jackpotWins.push({ jackpot, amount });
  return amount;
}
