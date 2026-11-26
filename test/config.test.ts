import { describe, expect, it } from 'vitest';
import { CC_BLANK, CC_COIN, CC_GEM, ConfigError, GEM_COLORS, loadConfig } from '../src/engine/index.ts';
import { realConfig, realRaw } from './helpers.ts';

describe('loadConfig on the exported workbook', () => {
  const cfg = realConfig();

  it('reads the expected shape', () => {
    expect(cfg.reels).toBe(5);
    expect(cfg.rows).toBe(3);
    expect(cfg.lines).toHaveLength(25);
    expect(cfg.bet).toBe(80);
    expect(cfg.ccSize).toBe(5);
    expect(cfg.ccStartSize).toBe(2);
    expect(cfg.ccStartSpins).toBe(5);
  });

  it('has the collector on reel 1 only and gems on every reel', () => {
    expect(cfg.baseReels[0]).toContain(cfg.collector);
    for (const r of cfg.baseReels.slice(1)) expect(r).not.toContain(cfg.collector);
    for (const r of cfg.baseReels) expect(r).toContain(cfg.gem);
  });

  it('draws gem colours 10/10/10/1', () => {
    expect(GEM_COLORS.map((_, i) => cfg.gemColor.probability(i) * 31)).toEqual([10, 10, 10, 1].map((x) => expect.closeTo(x, 9)));
  });

  it('keeps Major and Grand out of the bonus table, and jackpots off coins', () => {
    const names = (items: readonly { kind: string; jackpot?: number }[]) =>
      items.filter((p) => p.kind === 'jackpot').map((p) => cfg.jackpots[p.jackpot!].name);
    expect(names(cfg.mbBase.items)).toEqual(expect.arrayContaining(['Major', 'Grand']));
    expect(names(cfg.mbBonus.items)).not.toContain('Major');
    expect(names(cfg.mbBonus.items)).not.toContain('Grand');
    expect(names(cfg.coinPay.items)).toEqual([]);
  });

  it('has a strip for every collector size, made of gems, coins and blanks', () => {
    for (let k = 2; k <= 5; k++) {
      expect(cfg.ccStrips[k].length).toBeGreaterThan(0);
      for (const s of cfg.ccStrips[k]) expect([CC_BLANK, CC_GEM, CC_COIN]).toContain(s);
    }
  });

  it('grows 2×2 → 3×3 → 4×4 → 5×5 at 5, 9 and 12 gems with +3, +2, +1 spins', () => {
    expect(cfg.powerUps).toEqual([{ gems: 5, size: 3, spins: 3 }, { gems: 9, size: 4, spins: 2 }, { gems: 12, size: 5, spins: 1 }]);
  });

  it('has the five jackpots with Major $1,000 and Maxi $100', () => {
    expect(cfg.jackpots.map((j) => [j.name, j.resetCenti / 100, j.progressive])).toEqual([
      ['Mini', 1000, false], ['Minor', 2500, false], ['Maxi', 10000, false], ['Major', 100000, true], ['Grand', 1000000, true],
    ]);
    expect(cfg.jackpots[cfg.majorJackpot].incrementCenti).toBe(56);
    expect(cfg.jackpots[cfg.grandJackpot].incrementCenti).toBe(16);
  });

  it('throws on average 1 spin in 3', () => expect(cfg.throwChance.yes / cfg.throwChance.total).toBeCloseTo(1 / 3, 9));
});

describe('loadConfig validation', () => {
  const problemsFor = (patch: (raw: ReturnType<typeof realRaw>) => void): string[] => {
    const raw = realRaw();
    patch(raw);
    try {
      loadConfig(raw);
    } catch (e) {
      if (e instanceof ConfigError) return e.problems;
      throw e;
    }
    return [];
  };

  it('accepts the real config', () => expect(problemsFor(() => {})).toEqual([]));

  it.each([
    ['unknown reel symbol', (r: any) => (r.baseReels[2][5] = 'ZZ'), /Reel3 stop 6: unknown symbol ZZ/],
    ['collector off reel 1', (r: any) => (r.baseReels[3][0] = 'CL'), /Reel4 stop 1: CL may appear on Reel1 only/],
    ['no collector', (r: any) => (r.baseReels[0] = r.baseReels[0].map((s: string) => (s === 'CL' ? 'F1' : s))), /Reel1: contains no CL/],
    ['duplicate line', (r: any) => (r.lines[24] = [...r.lines[0]]), /line 25 duplicates/],
    ['missing pay row', (r: any) => r.pays.splice(0, 1), /no row for symbol M1/],
    ['Major in bonus table', (r: any) => (r.mbBonus[0].entry = 'Major'), /MBPay Bonus row 1: Major is only available in the base game/],
    ['jackpot on a coin', (r: any) => (r.coinPay[0].credits = 'Mini'), /Coin Pay row 1: must be a credit value/],
    ['unknown colour', (r: any) => (r.gemColors[3].name = 'Pink'), /unknown colour Pink/],
    ['missing pot trigger row', (r: any) => r.potTrigger.pop(), /Pot Trigger: no row for 15 gems/],
    ['bad strip symbol', (r: any) => (r.ccStrips['3'][0] = 'MB3'), /CC Strip 3x3 stop 1: must be MB1, MB2 or BL/],
    ['missing strip', (r: any) => delete r.ccStrips['4'], /CC Strip 4x4: missing/],
    ['power-up skipping a size', (r: any) => (r.powerUps[1].size = 5), /grow the collector by one/],
    ['zero weight', (r: any) => (r.throwCount[0].weight = 0), /Throw Count row 1: weight/],
    ['missing Yes row', (r: any) => r.spinCoin.shift(), /Spin Coin: needs exactly a Yes row and a No row/],
    ['missing setting', (r: any) => delete r.settings['CC Start Spins'], /"CC Start Spins"/],
    ['fractional increment', (r: any) => (r.jackpots[3].incrementPct = 0.7001), /not a whole centicredit/],
  ])('reports %s', (_name, patch, message) => {
    expect(problemsFor(patch).join('\n')).toMatch(message);
  });

  it('reports every problem at once', () => {
    const problems = problemsFor((r) => { r.baseReels[1][0] = 'ZZ'; r.throwCount[0].weight = -1; });
    expect(problems).toHaveLength(2);
  });
});
