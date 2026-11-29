/**
 * Simulation statistics. Stats observe RoundResults and never decide outcomes.
 * Accumulators are plain JSON so worker results can be merged.
 */
import { breakdownTotal, POT_THROW, POTS, type GameConfig, type RoundResult } from '../engine/index.ts';
import { binOf, PAYLOAD_BIN_COUNT, type ComponentDef } from './summary.ts';

/** Pot combinations as named in the report, by bitmask (bit p = pot p). */
const comboName = (mask: number) => POTS.filter((_, p) => mask & (1 << p)).join(' + ');

/**
 * Rows of the Game Component Summary, in report order. record() fills
 * compWin / compAwards in the same order.
 */
export function componentDefs(cfg: GameConfig): ComponentDef[] {
  return [
    { name: 'Base Game', counts: 'paid' },
    { name: 'Bonus', counts: 'triggered' },
    { name: 'Full Game', counts: 'paid' },
    ...Array.from({ length: (1 << POTS.length) - 1 }, (_, i): ComponentDef => ({ name: `Cash Collect: ${comboName(i + 1)}`, counts: 'triggered' })),
    { name: 'CC Gem Credits', counts: 'paid' },
    { name: 'CC Coin Credits', counts: 'paid' },
    ...cfg.jackpots.map((j): ComponentDef => ({ name: `${j.name} Jackpot`, counts: 'paid' })),
  ];
}

/** Upper bounds (× bet, exclusive) of the win-size buckets; the final bucket is open-ended. */
export const WIN_BUCKETS = [0, 1, 2, 5, 10, 20, 50, 100, 500, Infinity] as const;

export interface Stats {
  rounds: number;
  wagered: number;
  won: number;
  sumSq: number;
  hits: number;
  maxWin: number;
  baseLines: number;
  ccGemCredits: number;
  ccCoinCredits: number;
  jackpotPaid: number[];
  jackpotHits: number[];
  /** Base game spins by gem count (index 0..15). */
  baseGemCount: number[];
  collectorSpins: number;
  ccTriggers: number;
  ccByCollector: number;
  ccByDraw: number;
  /** Bonuses by popped-pot bitmask (bit p = pot p). */
  comboCount: number[];
  comboAward: number[];
  ccAward: number;
  ccSpins: number;
  /** Bonuses by final collector size (index = size). */
  ccFinalSize: number[];
  ccGems: number;
  ccCoinsCollected: number;
  ccCoinsLost: number;
  ccDoubles: number;
  ccSpinCoinSpins: number;
  ccPowerUpSpins: number;
  throwSpins: number;
  throwFired: number;
  throwGems: number;
  /** Rounds by win size: [=0, (0,1), [1,2), …] × bet. */
  winBuckets: number[];
  /** Game Component Summary: total win and awards per component (componentDefs order). */
  compWin: number[];
  compAwards: number[];
  /** Payloading: occurrences and win per bin (summary.ts PAYLOAD_BINS). */
  basePayCount: number[];
  basePayWin: number[];
  bonusPayCount: number[];
  bonusPayWin: number[];
  fullPayCount: number[];
  fullPayWin: number[];
}

export function emptyStats(cfg: GameConfig): Stats {
  const combos = 1 << POTS.length;
  return {
    rounds: 0, wagered: 0, won: 0, sumSq: 0, hits: 0, maxWin: 0,
    baseLines: 0, ccGemCredits: 0, ccCoinCredits: 0,
    jackpotPaid: cfg.jackpots.map(() => 0), jackpotHits: cfg.jackpots.map(() => 0),
    baseGemCount: new Array(cfg.reels * cfg.rows + 1).fill(0), collectorSpins: 0,
    ccTriggers: 0, ccByCollector: 0, ccByDraw: 0,
    comboCount: new Array(combos).fill(0), comboAward: new Array(combos).fill(0),
    ccAward: 0, ccSpins: 0, ccFinalSize: new Array(cfg.ccSize + 1).fill(0),
    ccGems: 0, ccCoinsCollected: 0, ccCoinsLost: 0, ccDoubles: 0, ccSpinCoinSpins: 0, ccPowerUpSpins: 0,
    throwSpins: 0, throwFired: 0, throwGems: 0,
    winBuckets: new Array(WIN_BUCKETS.length).fill(0),
    compWin: componentDefs(cfg).map(() => 0),
    compAwards: componentDefs(cfg).map(() => 0),
    basePayCount: new Array(PAYLOAD_BIN_COUNT).fill(0),
    basePayWin: new Array(PAYLOAD_BIN_COUNT).fill(0),
    bonusPayCount: new Array(PAYLOAD_BIN_COUNT).fill(0),
    bonusPayWin: new Array(PAYLOAD_BIN_COUNT).fill(0),
    fullPayCount: new Array(PAYLOAD_BIN_COUNT).fill(0),
    fullPayWin: new Array(PAYLOAD_BIN_COUNT).fill(0),
  };
}

export class ReconciliationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReconciliationError';
  }
}

export function record(s: Stats, r: RoundResult): void {
  // Reconcile: categorised sources must add up to the engine's total.
  const b = r.breakdown;
  const sum = breakdownTotal(b);
  if (sum !== r.totalWin) throw new ReconciliationError(`Round ${r.roundId}: breakdown ${sum} ≠ total ${r.totalWin}`);
  let jp = 0;
  for (const w of r.jackpotWins) jp += w.amount;
  if (jp !== b.jackpots.reduce((a, x) => a + x, 0)) throw new ReconciliationError(`Round ${r.roundId}: jackpot wins ≠ jackpot breakdown`);

  s.rounds++;
  s.wagered += r.bet;
  s.won += r.totalWin;
  s.sumSq += r.totalWin * r.totalWin;
  if (r.totalWin > 0) s.hits++;
  if (r.totalWin > s.maxWin) s.maxWin = r.totalWin;
  s.baseLines += b.baseLines;
  s.ccGemCredits += b.ccGemCredits;
  s.ccCoinCredits += b.ccCoinCredits;
  for (let i = 0; i < b.jackpots.length; i++) s.jackpotPaid[i] += b.jackpots[i];
  for (const w of r.jackpotWins) s.jackpotHits[w.jackpot]++;

  let mask = 0;
  let throwOn = false;
  let bonusTriggered = false;
  let bonusWin = 0;
  for (const e of r.events) {
    switch (e.type) {
      case 'spin':
        s.baseGemCount[e.gems.length]++;
        if (e.collectorLanded) s.collectorSpins++;
        if (e.pots.some(Boolean)) {
          s.ccTriggers++;
          if (e.collectorLanded) s.ccByCollector++;
          else s.ccByDraw++;
        }
        break;
      case 'ccStart':
        mask = e.pots.reduce((m, on, p) => (on ? m | (1 << p) : m), 0);
        bonusTriggered = true;
        throwOn = e.pots[POT_THROW];
        for (const m of e.moves) if (m.grow) s.ccPowerUpSpins += m.grow.spinsAdded;
        break;
      case 'ccSpin':
        s.ccCoinsCollected += e.coinsCollected.length;
        s.ccCoinsLost += e.coinsLost.length;
        for (const c of e.coinsCollected) s.ccSpinCoinSpins += c.spins;
        for (const i of [...e.landed, ...e.thrown]) if (i.prizes.length === 2) s.ccDoubles++;
        for (const m of e.moves) if (m.grow) s.ccPowerUpSpins += m.grow.spinsAdded;
        if (throwOn) s.throwSpins++;
        if (e.throwFired) { s.throwFired++; s.throwGems += e.thrown.length; }
        break;
      case 'ccEnd':
        bonusWin = e.total;
        s.comboCount[mask]++;
        s.comboAward[mask] += e.total;
        s.ccAward += e.total;
        s.ccSpins += e.spinsPlayed;
        s.ccFinalSize[e.finalSize]++;
        s.ccGems += e.gemsCollected;
        break;
    }
  }

  // Game Component Summary (componentDefs order) and payloading.
  const combos = (1 << POTS.length) - 1;
  const comp: [number, boolean][] = [
    [b.baseLines, b.baseLines > 0],
    [bonusWin, bonusTriggered],
    [r.totalWin, r.totalWin > 0],
    ...Array.from({ length: combos }, (_, i): [number, boolean] => (mask === i + 1 && bonusTriggered ? [bonusWin, true] : [0, false])),
    [b.ccGemCredits, b.ccGemCredits > 0],
    [b.ccCoinCredits, b.ccCoinCredits > 0],
    ...b.jackpots.map((j): [number, boolean] => [j, j > 0]),
  ];
  comp.forEach(([win, award], i) => { s.compWin[i] += win; if (award) s.compAwards[i]++; });
  let bin = binOf(b.baseLines, r.bet);
  s.basePayCount[bin]++; s.basePayWin[bin] += b.baseLines;
  bin = binOf(r.totalWin, r.bet);
  s.fullPayCount[bin]++; s.fullPayWin[bin] += r.totalWin;
  if (bonusTriggered) { bin = binOf(bonusWin, r.bet); s.bonusPayCount[bin]++; s.bonusPayWin[bin] += bonusWin; }

  const x = r.totalWin / r.bet;
  let k = 0;
  if (r.totalWin > 0) { k = 1; while (x >= WIN_BUCKETS[k]) k++; }
  s.winBuckets[k]++;
}

export function merge(a: Stats, b: Stats): Stats {
  const out = structuredClone(a) as unknown as Record<string, number | number[]>;
  for (const [k, v] of Object.entries(b)) {
    if (k === 'maxWin') out[k] = Math.max(out[k] as number, v as number);
    else if (Array.isArray(v)) out[k] = (out[k] as number[]).map((x, i) => x + v[i]);
    else out[k] = (out[k] as number) + (v as number);
  }
  return out as unknown as Stats;
}
