/**
 * The simulated base game must agree with the exact analysis: line return,
 * collector rate, Cash Collect trigger rate and each pot's pop rate.
 */
import { describe, expect, it } from 'vitest';
import { createState, playRound, POTS, MersenneTwister, settleRound } from '../src/engine/index.ts';
import { exactBase } from '../src/sim/exact.ts';
import { realConfig } from './helpers.ts';

describe('simulated base game matches exact analysis', () => {
  const cfg = realConfig();
  const exact = exactBase(cfg);
  const n = 300_000;
  const state = createState(cfg, 1e15);
  const src = new MersenneTwister(9);
  let lineSum = 0, lineSq = 0, collector = 0, trigger = 0;
  const pots = POTS.map(() => 0);
  for (let i = 0; i < n; i++) {
    const r = playRound(cfg, state, src);
    settleRound(state, r);
    const s = r.events[0];
    if (s.type !== 'spin') throw new Error('first event must be the base spin');
    lineSum += s.lineTotal;
    lineSq += s.lineTotal * s.lineTotal;
    if (s.collectorLanded) collector++;
    if (s.pots.some(Boolean)) trigger++;
    s.pots.forEach((on, p) => { if (on) pots[p]++; });
  }
  const zMean = (sum: number, sq: number, mu: number) => {
    const mean = sum / n;
    const sd = Math.sqrt(sq / n - mean * mean);
    return Math.abs(mean - mu) / (sd / Math.sqrt(n));
  };
  const zRate = (hits: number, p: number) => Math.abs(hits / n - p) / Math.sqrt((p * (1 - p)) / n);

  it('line return', () => expect(zMean(lineSum, lineSq, exact.lineReturn * cfg.bet)).toBeLessThan(4));
  it('collector rate', () => expect(zRate(collector, exact.pCollector)).toBeLessThan(4));
  it('Cash Collect trigger rate', () => expect(zRate(trigger, exact.pTrigger)).toBeLessThan(4));
  it.each(POTS.map((name, p) => [name, p] as const))('%s pot rate', (_name, p) => expect(zRate(pots[p], exact.potProb[p])).toBeLessThan(4));
  it('pot combinations sum to the trigger rate', () =>
    expect(exact.comboProb.slice(1).reduce((a, b) => a + b, 0)).toBeCloseTo(exact.pTrigger, 12));
});
