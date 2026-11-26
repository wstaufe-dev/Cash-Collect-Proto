/**
 * Debug preconditions. Base game stops that set up a scenario, played by the
 * normal engine (gem colours, values and pot draws are still drawn as usual),
 * and, for the pot scenarios, which pots Cash Collect starts with.
 */
import { evaluateLines, windowFor, type GameConfig } from '../../../src/engine/index.ts';

export type Scenario = 'collector' | 'spins' | 'doubles' | 'throw' | 'all' | 'bigwin';

export interface Forced {
  stops?: number[];
  pots?: boolean[];
}

interface Window { stop: number; cl: boolean; gems: number }

function windows(cfg: GameConfig, reel: number): Window[] {
  const strip = cfg.baseReels[reel];
  return strip.map((_, stop) => {
    let cl = false, gems = 0;
    for (let r = 0; r < cfg.rows; r++) {
      const s = strip[(stop + r) % strip.length];
      if (s === cfg.collector) cl = true;
      if (s === cfg.gem) gems++;
    }
    return { stop, cl, gems };
  });
}

const pick = <T>(xs: T[]): T => xs[Math.floor(Math.random() * xs.length)];

/** The collector on reel 1 and 3–6 gems on the other reels. */
function collectorStops(cfg: GameConfig): number[] | null {
  const w = cfg.baseReels.map((_, r) => windows(cfg, r));
  const first = w[0].filter((x) => x.cl);
  if (!first.length) return null;
  for (let i = 0; i < 20000; i++) {
    const rest = w.slice(1).map((l) => pick(l));
    const n = rest.reduce((a, x) => a + x.gems, 0);
    if (n >= 3 && n <= 6) return [pick(first).stop, ...rest.map((x) => x.stop)];
  }
  return null;
}

export function forcedFor(cfg: GameConfig, scenario: Scenario): Forced {
  const pots: Record<string, boolean[]> = {
    spins: [true, false, false], doubles: [false, true, false], throw: [false, false, true], all: [true, true, true],
  };
  switch (scenario) {
    case 'collector': return { stops: collectorStops(cfg) ?? undefined };
    case 'bigwin': {
      let best: number[] | undefined;
      let bestPay = -1;
      for (let i = 0; i < 4000; i++) {
        const stops = cfg.baseReels.map((s) => Math.floor(Math.random() * s.length));
        const grid = windowFor(cfg, cfg.baseReels, stops);
        if (grid.some((s) => s === cfg.gem || s === cfg.collector)) continue;
        const pay = evaluateLines(cfg, grid).reduce((a, x) => a + x.pay, 0);
        if (pay > bestPay) { bestPay = pay; best = stops; }
      }
      return { stops: best };
    }
    default: return { stops: collectorStops(cfg) ?? undefined, pots: pots[scenario] };
  }
}
