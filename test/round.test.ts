import { describe, expect, it } from 'vitest';
import {
  breakdownTotal, cashIn, cashOut, createState, playRound, POT_DOUBLES, POT_SPINS, POT_THROW, MersenneTwister,
  SettlementError, settleRound, TRI,
  type CcItem, type Frame, type GameConfig, type GameEvent, type RoundResult,
} from '../src/engine/index.ts';
import { realConfig } from './helpers.ts';

const BIG = 1e12;
const ofType = <T extends GameEvent['type']>(events: GameEvent[], t: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === t);

describe('wager, meters and settlement', () => {
  const cfg = realConfig();

  it('debits the bet and credits the win only on settlement', () => {
    const state = createState(cfg, 1000);
    const result = playRound(cfg, state, new MersenneTwister(3));
    expect(state.credits).toBe(1000 - cfg.bet);
    settleRound(state, result);
    expect(state.credits).toBe(1000 - cfg.bet + result.totalWin);
  });

  it('adds 0.56 cr to Major and 0.16 cr to Grand per spin', () => {
    const state = createState(cfg, BIG);
    const r = playRound(cfg, state, new MersenneTwister(5), { forceBaseStops: [0, 0, 0, 0, 0] });
    if (r.jackpotWins.length === 0) {
      expect(r.metersAtStart[cfg.majorJackpot]).toBe(10_000_000 + 56);
      expect(r.metersAtStart[cfg.grandJackpot]).toBe(100_000_000 + 16);
    }
  });

  it('rejects stale, duplicate and out-of-order settlement', () => {
    const state = createState(cfg, BIG);
    const r1 = playRound(cfg, state, new MersenneTwister(1));
    expect(() => playRound(cfg, state, new MersenneTwister(2))).toThrow(SettlementError);
    settleRound(state, r1);
    expect(() => settleRound(state, r1)).toThrow(SettlementError);
  });

  it('refuses to play without enough credits', () => {
    expect(() => playRound(cfg, createState(cfg, cfg.bet - 1), new MersenneTwister(1))).toThrow(SettlementError);
  });

  it('is deterministic for a seed', () => {
    const run = () => playRound(cfg, createState(cfg, BIG), new MersenneTwister(42), { forcePots: [true, true, true] });
    expect(run()).toEqual(run());
  });

  it('allows cash in and out only between rounds', () => {
    const state = createState(cfg, 0);
    cashIn(state, 500);
    const r = playRound(cfg, state, new MersenneTwister(1));
    expect(() => cashIn(state, 10)).toThrow();
    expect(() => cashOut(state)).toThrow();
    settleRound(state, r);
    expect(cashOut(state)).toBe(420 + r.totalWin);
  });
});

/** Plays seeded rounds until `want` of them trigger Cash Collect (optionally forcing pots). */
function bonusRounds(cfg: GameConfig, want: number, forcePots?: boolean[]): RoundResult[] {
  const state = createState(cfg, BIG);
  const out: RoundResult[] = [];
  for (let seed = 1; out.length < want; seed++) {
    const r = playRound(cfg, state, new MersenneTwister(seed), forcePots ? { forcePots } : {});
    settleRound(state, r);
    if (r.events.some((e) => e.type === 'ccStart')) out.push(r);
  }
  return out;
}

describe('pots', () => {
  const cfg = realConfig();
  const state = createState(cfg, BIG);
  const spins = Array.from({ length: 20_000 }, (_, i) => {
    const r = playRound(cfg, state, new MersenneTwister(1000 + i));
    settleRound(state, r);
    return ofType(r.events, 'spin')[0];
  });

  it('counts each pot\'s colour plus Tri', () => {
    for (const s of spins) for (let p = 0; p < 3; p++)
      expect(s.potGems[p]).toBe(s.gems.filter((g) => g.color === p || g.color === TRI).length);
  });

  it('pops every pot with gems when the collector lands, without drawing', () => {
    const withCl = spins.filter((s) => s.collectorLanded && s.gems.length > 0);
    expect(withCl.length).toBeGreaterThan(50);
    for (const s of withCl) {
      expect(s.pots).toEqual(s.potGems.map((n) => n > 0));
      expect(s.potDraws).toEqual([null, null, null]);
    }
  });

  it('draws once for each pot with gems when the collector does not land', () => {
    for (const s of spins.filter((x) => !x.collectorLanded)) {
      s.potGems.forEach((n, p) => {
        if (n === 0) { expect(s.potDraws[p]).toBeNull(); expect(s.pots[p]).toBe(false); }
        else expect(s.pots[p]).toBe(s.potDraws[p]);
      });
    }
  });

  it('starts Cash Collect exactly when a pot pops, with those pots', () => {
    const r = bonusRounds(cfg, 50);
    for (const x of r) expect(ofType(x.events, 'ccStart')[0].pots).toEqual(ofType(x.events, 'spin')[0].pots);
  });
});

describe('Cash Collect rules over many seeded bonuses', () => {
  const cfg = realConfig();
  const N = cfg.ccSize;
  const inside = (f: Frame, cell: number) => {
    const c = Math.floor(cell / N), r = cell % N;
    return c >= f.x && c < f.x + f.size && r >= f.y && r < f.y + f.size;
  };
  const inGrid = (f: Frame) => f.x >= 0 && f.y >= 0 && f.x + f.size <= N && f.y + f.size <= N;
  const rounds = [
    ...bonusRounds(cfg, 400),
    ...bonusRounds(cfg, 200, [true, false, false]),
    ...bonusRounds(cfg, 200, [false, true, false]),
    ...bonusRounds(cfg, 200, [false, false, true]),
    ...bonusRounds(cfg, 200, [true, true, true]),
  ];

  it('holds every rule', () => {
    for (const r of rounds) {
      expect(breakdownTotal(r.breakdown)).toBe(r.totalWin);
      const spin = ofType(r.events, 'spin')[0];
      const start = ofType(r.events, 'ccStart')[0];
      const steps = ofType(r.events, 'ccSpin');
      const end = ofType(r.events, 'ccEnd')[0];
      const pots = start.pots;

      // Trigger gems sit on the bottom three rows at their reel positions, with their base values.
      expect(start.items.map((i) => i.cell)).toEqual(spin.gems.map((g) => Math.floor(g.cell / 3) * N + (g.cell % 3) + 2));
      expect(start.items.map((i) => i.prizes[0])).toEqual(spin.gems.map((g) => g.prize));
      expect(start.frame.size).toBe(cfg.ccStartSize);
      expect(inGrid(start.frame)).toBe(true);

      let bar = 0;
      let size = cfg.ccStartSize;
      let paid = 0;
      let powerUp = 0;
      const checkMoves = (moves: typeof start.moves, gems: CcItem[]) => {
        const seen = new Set<number>();
        let added = 0;
        for (const m of moves) {
          expect(m.frame.size).toBe(size);
          expect(inGrid(m.frame)).toBe(true);
          for (const c of m.collected) {
            expect(inside(m.frame, c.cell)).toBe(true);
            expect(seen.has(c.id)).toBe(false);
            seen.add(c.id);
            bar += gems.find((g) => g.id === c.id)!.prizes.length;
            paid += c.amounts.reduce((a, b) => a + b, 0);
          }
          expect(m.bar).toBe(bar);
          if (m.grow) {
            let spinsAdded = 0;
            while (powerUp < cfg.powerUps.length && bar >= cfg.powerUps[powerUp].gems) spinsAdded += cfg.powerUps[powerUp++].spins;
            size = cfg.powerUps[powerUp - 1].size;
            expect(m.grow.frame.size).toBe(size);
            expect(m.grow.spinsAdded).toBe(spinsAdded);
            expect(inGrid(m.grow.frame)).toBe(true);
            added += spinsAdded;
          } else {
            expect(powerUp >= cfg.powerUps.length || bar < cfg.powerUps[powerUp].gems).toBe(true);
          }
        }
        // Every gem is collected exactly once.
        expect([...seen].sort((a, b) => a - b)).toEqual(gems.map((g) => g.id).sort((a, b) => a - b));
        return added;
      };

      const startAdded = checkMoves(start.moves, start.items);
      expect(start.spinsLeft).toBe(cfg.ccStartSpins + startAdded);
      let spinsLeft = start.spinsLeft;

      for (const s of steps) {
        expect(s.stripSize).toBe(size);
        // Each cell shows its strip stop: gems on MB1, coins on MB2, blanks (and snowballs) elsewhere.
        const strip = cfg.ccStrips[size];
        expect(s.stops).toHaveLength(N * N);
        for (let cell = 0; cell < N * N; cell++) {
          const item = s.landed.find((i) => i.cell === cell);
          expect(strip[s.stops[cell]]).toBe(item ? (item.kind === 'gem' ? 1 : 2) : 0);
        }
        expect(s.frame.size).toBe(size);
        const cells = [...s.landed, ...s.thrown].map((i) => i.cell);
        expect(new Set(cells).size).toBe(cells.length); // snowballs land on blank cells only
        for (const i of [...s.landed, ...s.thrown]) {
          if (!pots[POT_DOUBLES]) expect(i.prizes).toHaveLength(1);
          for (const p of i.prizes) {
            if (p.kind === 'spins') { expect(i.kind).toBe('coin'); expect(pots[POT_SPINS]).toBe(true); }
            if (p.kind === 'jackpot') {
              expect(i.kind).toBe('gem');
              expect([cfg.majorJackpot, cfg.grandJackpot]).not.toContain(p.jackpot);
            }
          }
        }
        if (!pots[POT_THROW]) expect(s.throwFired).toBe(false);
        if (!s.throwFired) expect(s.thrown).toHaveLength(0);
        for (const t of s.thrown) expect(t.kind).toBe('gem');

        const coins = s.landed.filter((i) => i.kind === 'coin');
        expect(s.coinsCollected.map((c) => c.id)).toEqual(coins.filter((c) => inside(s.frame, c.cell)).map((c) => c.id));
        expect(s.coinsLost).toEqual(coins.filter((c) => !inside(s.frame, c.cell)).map((c) => c.id));
        let added = 0;
        for (const c of s.coinsCollected) {
          paid += c.amounts.reduce((a, b) => a + b, 0);
          added += c.spins;
        }
        added += checkMoves(s.moves, [...s.landed.filter((i) => i.kind === 'gem'), ...s.thrown]);
        expect(s.spinsAdded).toBe(added);
        expect(s.spinsLeft).toBe(spinsLeft - 1 + added);
        spinsLeft = s.spinsLeft;
        expect(s.total).toBe(paid);
      }
      expect(spinsLeft).toBe(0);
      expect(end.spinsPlayed).toBe(steps.length);
      expect(end.finalSize).toBe(size);
      expect(end.total).toBe(paid);
      expect(end.gemCredits + end.coinCredits + end.jackpotTotal).toBe(end.total);
      expect(r.totalWin).toBe(spin.lineTotal + end.total);
    }
  });

  it('exercises every modifier', () => {
    const all = rounds.flatMap((r) => ofType(r.events, 'ccSpin'));
    expect(all.some((s) => s.throwFired && s.thrown.length > 0)).toBe(true);
    expect(all.some((s) => s.landed.some((i) => i.prizes.length === 2))).toBe(true);
    expect(all.some((s) => s.coinsCollected.some((c) => c.spins > 0))).toBe(true);
    expect(rounds.some((r) => ofType(r.events, 'ccEnd')[0].finalSize === N)).toBe(true);
  });
});
