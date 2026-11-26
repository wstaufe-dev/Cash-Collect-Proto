/**
 * Semantic events returned by the engine. The playable game animates them
 * in order; the simulator aggregates them. Neither recalculates their values.
 *
 * Cells: base game cell = reel * 3 + row; Cash Collect cell = col * 5 + row
 * (row 0 = top in both).
 */
import type { Prize } from './config.ts';
import type { LineWin } from './evaluate.ts';

/** A gem on the base game reels: its colour (index into GEM_COLORS) and value. */
export interface GemLanding {
  cell: number;
  color: number;
  prize: Prize;
}

export interface SpinEvent {
  type: 'spin';
  stops: number[];
  grid: number[];
  lineWins: LineWin[];
  lineTotal: number;
  gems: GemLanding[];
  /** True if CL is visible on reel 1. */
  collectorLanded: boolean;
  /** Gems counting for each pot (its colour plus Tri). */
  potGems: number[];
  /** For each pot: true/false if it drew on Pot Trigger (no CL), null if it did not draw. */
  potDraws: (boolean | null)[];
  /** Which pots popped. */
  pots: boolean[];
}

/** The collector box: top-left column and row, and its size. */
export interface Frame { x: number; y: number; size: number }

/** A gem or coin on the Cash Collect grid. */
export interface CcItem {
  /** Unique within the round. */
  id: number;
  cell: number;
  kind: 'gem' | 'coin';
  /** One prize, or two for a double. */
  prizes: Prize[];
  /** Base game gem colour (trigger gems only). */
  color?: number;
  source: 'trigger' | 'strip' | 'throw';
}

/** What collecting an item paid: credits per prize (jackpots at their value then), and spins added. */
export interface CcCollect {
  id: number;
  cell: number;
  amounts: number[];
  spins: number;
}

/** One step of the collector: it moves to `frame`, collects the gems now inside, and may grow. */
export interface CcMove {
  frame: Frame;
  collected: CcCollect[];
  /** Power-up bar after this step. */
  bar: number;
  /** Set when the bar reached a power-up: the frame after growing, and spins added. */
  grow: { frame: Frame; spinsAdded: number } | null;
}

export interface CcStartEvent {
  type: 'ccStart';
  pots: boolean[];
  /** Where the collector starts, before collecting the trigger gems. */
  frame: Frame;
  /** The trigger gems, placed on the bottom three rows. */
  items: CcItem[];
  /** The collector collecting the trigger gems. */
  moves: CcMove[];
  spinsLeft: number;
  total: number;
  meters: number[];
}

export interface CcSpinEvent {
  type: 'ccSpin';
  /** 1-based spin number. */
  spin: number;
  /** Collector size whose strip was used. */
  stripSize: number;
  /** Strip stop for each of the 25 cells (index = cell). */
  stops: number[];
  /** Frame when the cells stopped (decides which coins count). */
  frame: Frame;
  /** Gems and coins that landed on the strip. */
  landed: CcItem[];
  /** Gems thrown by Snow Throw this spin (empty if it did not fire). */
  thrown: CcItem[];
  throwFired: boolean;
  /** Coins inside the frame, collected. */
  coinsCollected: CcCollect[];
  /** Ids of coins outside the frame, lost (shown dimmed). */
  coinsLost: number[];
  moves: CcMove[];
  /** Spins added this spin (spin coins and power-ups). */
  spinsAdded: number;
  spinsLeft: number;
  total: number;
  meters: number[];
}

export interface CcEndEvent {
  type: 'ccEnd';
  pots: boolean[];
  spinsPlayed: number;
  finalSize: number;
  gemsCollected: number;
  gemCredits: number;
  coinCredits: number;
  jackpotTotal: number;
  total: number;
  meters: number[];
}

export interface RoundEndEvent { type: 'roundEnd'; totalWin: number }

export type GameEvent = SpinEvent | CcStartEvent | CcSpinEvent | CcEndEvent | RoundEndEvent;

/** Where each credit of a round's win came from. Sums to RoundResult.totalWin. */
export interface WinBreakdown {
  baseLines: number;
  /** Credit values of collected gems (trigger, strip and thrown). */
  ccGemCredits: number;
  /** Credit values of collected coins. */
  ccCoinCredits: number;
  /** Jackpot awards by jackpot index. */
  jackpots: number[];
}

export interface RoundResult {
  roundId: number;
  bet: number;
  /** Meter values (centicredits) once this round's contributions are added, before any award. */
  metersAtStart: number[];
  events: GameEvent[];
  breakdown: WinBreakdown;
  totalWin: number;
  /** Meter values (centicredits) after this round's contributions and resets. */
  metersAfter: number[];
  /** Jackpot wins in this round, in award order. */
  jackpotWins: { jackpot: number; amount: number }[];
}

export function breakdownTotal(b: WinBreakdown): number {
  let t = b.baseLines + b.ccGemCredits + b.ccCoinCredits;
  for (const j of b.jackpots) t += j;
  return t;
}
