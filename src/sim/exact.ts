/**
 * Exact base game figures, computed analytically from the strips and tables.
 * These are an independent check on the simulator.
 *
 * - Line return: a uniform stop makes every row's symbol on a reel follow
 *   that strip's symbol frequencies, so each line has the same expected pay.
 *   Enumerating every symbol combination with the engine's own
 *   evaluateSequence gives the exact value per line, times the number of lines.
 * - Pot pops: each reel's (collector visible, gem count) distribution comes
 *   from enumerating its stops; reels are independent, so the gem counts are
 *   convolved. For each total, gem colours are multinomial, and each pot pops
 *   with certainty (collector) or by its Pot Trigger draw.
 */
import { GEM_COLORS, POTS, TRI, evaluateSequence, type GameConfig } from '../engine/index.ts';

export interface ExactBase {
  lineReturn: number;
  /** gemDist[n] = chance of n gems on screen. */
  gemDist: number[];
  pCollector: number;
  /** Chance Cash Collect triggers, split by collector and by draw. */
  pTrigger: number;
  pTriggerCollector: number;
  pTriggerDraw: number;
  /** comboProb[mask] = chance exactly the pots in bitmask `mask` pop (bit p = pot p). */
  comboProb: number[];
  /** Chance each pot pops. */
  potProb: number[];
}

function symbolFrequencies(strip: number[], nSymbols: number): number[] {
  const f = new Array<number>(nSymbols).fill(0);
  for (const s of strip) f[s] += 1 / strip.length;
  return f;
}

/** Expected pay of one line (credits). */
export function exactLinePay(cfg: GameConfig, strips: number[][]): number {
  const freqs = strips.map((s) => symbolFrequencies(s, cfg.symbols.length));
  const present = freqs.map((f) => f.map((p, s) => [s, p] as const).filter(([, p]) => p > 0));
  const seq = new Array<number>(cfg.reels);
  let ev = 0;
  const walk = (reel: number, prob: number) => {
    if (reel === cfg.reels) {
      ev += prob * evaluateSequence(cfg, seq)[2];
      return;
    }
    for (const [s, p] of present[reel]) {
      seq[reel] = s;
      walk(reel + 1, prob * p);
    }
  };
  walk(0, 1);
  return ev;
}

export function convolve(a: number[], b: number[]): number[] {
  const out = new Array<number>(a.length + b.length - 1).fill(0);
  a.forEach((x, i) => b.forEach((y, j) => (out[i + j] += x * y)));
  return out;
}

/** dist[cl][n] for one reel: chance the collector is (cl=1) or isn't (0) visible with n gems. */
function reelJoint(cfg: GameConfig, strip: number[]): number[][] {
  const d = [new Array<number>(cfg.rows + 1).fill(0), new Array<number>(cfg.rows + 1).fill(0)];
  for (let stop = 0; stop < strip.length; stop++) {
    let n = 0, cl = 0;
    for (let r = 0; r < cfg.rows; r++) {
      const s = strip[(stop + r) % strip.length];
      if (s === cfg.gem) n++;
      if (s === cfg.collector) cl = 1;
    }
    d[cl][n] += 1 / strip.length;
  }
  return d;
}

export function exactBase(cfg: GameConfig): ExactBase {
  const strips = cfg.baseReels;
  const lineReturn = (exactLinePay(cfg, strips) * cfg.lines.length) / cfg.bet;

  // Gem count by collector visibility (the collector is on reel 1 only).
  const others = strips.slice(1).map((s) => reelJoint(cfg, s)).map(([a, b]) => a.map((x, i) => x + b[i])).reduce(convolve, [1]);
  const r1 = reelJoint(cfg, strips[0]);
  const byCl = [convolve(r1[0], others), convolve(r1[1], others)];
  const gemDist = byCl[0].map((p, n) => p + byCl[1][n]);
  const pCollector = byCl[1].reduce((a, b) => a + b, 0);

  const w = GEM_COLORS.map((_, c) => cfg.gemColor.probability(c));
  const fact = [1];
  for (let i = 1; i <= gemDist.length; i++) fact[i] = fact[i - 1] * i;
  const comboProb = new Array<number>(1 << POTS.length).fill(0);

  for (let cl = 0; cl <= 1; cl++) {
    byCl[cl].forEach((pN, N) => {
      if (pN === 0 || N === 0) { comboProb[0] += pN; return; }
      // Enumerate colour counts (g, b, r, t) with g + b + r + t = N.
      for (let g = 0; g <= N; g++) for (let b = 0; b <= N - g; b++) for (let r = 0; r <= N - g - b; r++) {
        const t = N - g - b - r;
        const pc = (fact[N] / (fact[g] * fact[b] * fact[r] * fact[t])) * w[0] ** g * w[1] ** b * w[2] ** r * w[TRI] ** t;
        const counts = [g + t, b + t, r + t];
        const popP = counts.map((k) => (k === 0 ? 0 : cl ? 1 : cfg.potTrigger[k].yes / cfg.potTrigger[k].total));
        for (let mask = 0; mask < comboProb.length; mask++) {
          let p = pN * pc;
          for (let pot = 0; pot < POTS.length; pot++) p *= mask & (1 << pot) ? popP[pot] : 1 - popP[pot];
          comboProb[mask] += p;
        }
      }
    });
  }
  // Collector with no gems never triggers; split the trigger chance by route.
  let pTriggerCollector = 0;
  byCl[1].forEach((p, n) => { if (n > 0) pTriggerCollector += p; });
  const pTrigger = 1 - comboProb[0];
  const potProb = POTS.map((_, pot) => comboProb.reduce((a, p, mask) => a + (mask & (1 << pot) ? p : 0), 0));

  return {
    lineReturn, gemDist, pCollector, pTrigger, pTriggerCollector, pTriggerDraw: pTrigger - pTriggerCollector,
    comboProb, potProb,
  };
}
