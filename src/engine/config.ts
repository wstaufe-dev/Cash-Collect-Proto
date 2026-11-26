/**
 * Shared configuration loader.
 *
 * RawConfig is the JSON exported from the math workbook. loadConfig()
 * validates it and turns it into the typed, normalised GameConfig that both
 * the playable game and the simulator use. No other code reads RawConfig.
 *
 * Units: awards are whole credits. Progressive meters are kept in
 * centicredits (1/100 cr) so that per-bet increments stay integers.
 */
import { WeightedTable } from './rng.ts';

export type JackpotType = 'Static' | 'Progressive';
type Entry = string | number;

export interface RawConfig {
  source: { file: string; sha256: string };
  symbols: string[];
  pays: { symbol: string; pays: number[] }[];
  lines: number[][];
  baseReels: string[][];
  gemColors: { name: string; weight: number }[];
  potTrigger: { count: number; yes: number; no: number }[];
  mbBase: { entry: Entry; weight: number }[];
  mbBonus: { entry: Entry; weight: number }[];
  coinPay: { credits: number; weight: number }[];
  /** Cash Collect strips by collector size, e.g. { "2": [...], "3": [...] }. */
  ccStrips: Record<string, string[]>;
  powerUps: { gems: number; size: number; spins: number }[];
  spinCoin: { outcome: string; weight: number }[];
  spinCoinAward: { spins: number; weight: number }[];
  doubleChance: { kind: string; yes: number; no: number }[];
  throwChance: { outcome: string; weight: number }[];
  throwCount: { count: number; weight: number }[];
  jackpots: { name: string; reset: number; incrementPct: number; type: JackpotType }[];
  settings: Record<string, number>;
}

/** Gem colours. Colours 0–2 belong to pots 0–2; Tri counts for all three. */
export const GEM_COLORS = ['Green', 'Blue', 'Red', 'Tri'] as const;
export const TRI = 3;
/** Pots, indexed like their colours. */
export const POTS = ['Spins', 'Doubles', 'Throw'] as const;
export const POT_SPINS = 0;
export const POT_DOUBLES = 1;
export const POT_THROW = 2;

/** What a Cash Collect strip stop shows. */
export const CC_BLANK = 0;
export const CC_GEM = 1;
export const CC_COIN = 2;
const CC_SYMBOLS: Record<string, number> = { BL: CC_BLANK, MB1: CC_GEM, MB2: CC_COIN };

export type Prize =
  | { kind: 'credits'; credits: number }
  | { kind: 'jackpot'; jackpot: number /* index into GameConfig.jackpots */ }
  | { kind: 'spins'; spins: number };

export interface Jackpot {
  name: string;
  progressive: boolean;
  resetCenti: number;
  /** Centicredits added to the meter on each spin (0 for static). */
  incrementCenti: number;
}

/** A yes/no draw: yes with probability yes / total. */
export interface Chance { yes: number; total: number }

export interface PowerUp { gems: number; size: number; spins: number }

export interface GameConfig {
  sourceFile: string;
  sourceSha256: string;
  reels: number;
  rows: number;
  symbols: string[];
  symbolId: Readonly<Record<string, number>>;
  wild: number;
  collector: number;
  gem: number;
  /** linePay[symbol][count] in credits, count 0..reels. */
  linePay: number[][];
  /** lines[line][reel] = row index (0 = top). */
  lines: number[][];
  baseReels: number[][];
  gemColor: WeightedTable<number>;
  /** potTrigger[n] = chance that n gems of a pot's colour pop it without the collector (n = 1..15). */
  potTrigger: Chance[];
  mbBase: WeightedTable<Prize>;
  mbBonus: WeightedTable<Prize>;
  coinPay: WeightedTable<Prize>;
  /** Cash Collect grid is ccSize × ccSize. */
  ccSize: number;
  /** ccStrips[size] = strip used while the collector is size × size (CC_BLANK / CC_GEM / CC_COIN). */
  ccStrips: number[][];
  ccStartSize: number;
  ccStartSpins: number;
  powerUps: PowerUp[];
  spinCoin: Chance;
  spinCoinAward: WeightedTable<Prize>;
  doubleGem: Chance;
  doubleCoin: Chance;
  throwChance: Chance;
  throwCount: WeightedTable<number>;
  jackpots: Jackpot[];
  majorJackpot: number;
  grandJackpot: number;
  bet: number;
  /** Value of one credit in cents (1 = a 1¢ game). Presentation only; the engine works in credits. */
  denomCents: number;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid game config:\n  - ${problems.join('\n  - ')}`);
    this.name = 'ConfigError';
  }
}

const ROWS = 3;
const REELS = 5;
const CC_SIZE = 5;
const MAX_WEIGHT_TOTAL = 2 ** 31;
const REQUIRED_SETTINGS = ['Bet', 'Lines', 'Denomination Cents', 'CC Start Spins', 'CC Start Size'] as const;
const BASE_ONLY_JACKPOTS = ['Major', 'Grand'];

export function loadConfig(raw: RawConfig): GameConfig {
  const problems: string[] = [];
  const fail = (msg: string) => problems.push(msg);
  const isNonNegInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  const isPosInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v > 0;
  const total = (ws: number[]) => ws.reduce((a, b) => a + b, 0);

  /** Builds a weighted table, reporting bad weights. Returns null if unusable. */
  function weighted<T>(label: string, items: T[], weights: number[]): WeightedTable<T> {
    if (items.length === 0) fail(`${label}: table is empty`);
    weights.forEach((w, i) => { if (!isPosInt(w)) fail(`${label} row ${i + 1}: weight must be a positive integer (got ${w})`); });
    if (total(weights) >= MAX_WEIGHT_TOTAL) fail(`${label}: weight total must be below 2^31`);
    const ok = items.length > 0 && weights.every(isPosInt) && total(weights) < MAX_WEIGHT_TOTAL;
    return ok ? new WeightedTable(items, weights) : (null as unknown as WeightedTable<T>);
  }
  function chance(label: string, yes: number, no: number): Chance {
    if (!isNonNegInt(yes) || !isNonNegInt(no) || yes + no === 0) fail(`${label}: needs non-negative integer weights with a positive total`);
    return { yes, total: yes + no };
  }
  /** A two-row Yes/No table. */
  function yesNo(label: string, rows: { outcome: string; weight: number }[]): Chance {
    const yes = rows.find((r) => r.outcome === 'Yes');
    const no = rows.find((r) => r.outcome === 'No');
    if (!yes || !no || rows.length !== 2) { fail(`${label}: needs exactly a Yes row and a No row`); return { yes: 0, total: 1 }; }
    return chance(label, yes.weight, no.weight);
  }

  // Symbols
  const symbols = raw.symbols;
  const symbolId: Record<string, number> = {};
  symbols.forEach((s, i) => {
    if (s in symbolId) fail(`Symbols: duplicate symbol ${s}`);
    symbolId[s] = i;
  });
  for (const s of ['WW', 'CL', 'MB']) if (!(s in symbolId)) fail(`Symbols: required symbol ${s} missing`);

  // Settings
  const settings = raw.settings;
  for (const k of REQUIRED_SETTINGS) if (!isPosInt(settings[k])) fail(`Setting "${k}" must be a positive integer (got ${settings[k]})`);
  const reels = raw.baseReels.length;
  if (reels !== REELS) fail(`Base reels: expected ${REELS} reels, found ${reels}`);

  // Pays
  const linePay = symbols.map(() => new Array<number>(REELS + 1).fill(0));
  const paid = new Set<string>();
  for (const { symbol, pays } of raw.pays) {
    if (!(symbol in symbolId)) { fail(`Pays: unknown symbol ${symbol}`); continue; }
    if (paid.has(symbol)) fail(`Pays: duplicate row for ${symbol}`);
    paid.add(symbol);
    if (pays.length !== 3 || !pays.every(isNonNegInt)) { fail(`Pays: ${symbol} needs three non-negative integer pays (3/4/5 OAK)`); continue; }
    pays.forEach((p, i) => (linePay[symbolId[symbol]][3 + i] = p));
  }
  for (const s of symbols) if (!paid.has(s)) fail(`Pays: no row for symbol ${s}`);
  for (const s of ['WW', 'CL', 'MB']) if (s in symbolId && linePay[symbolId[s]].some((p) => p > 0))
    fail(`Pays: ${s} has line pays, but it is not a line-paying symbol`);

  // Lines
  const lines = raw.lines;
  if (lines.length !== settings['Lines']) fail(`Lines: table has ${lines.length} lines but Setting "Lines" is ${settings['Lines']}`);
  const seen = new Set<string>();
  lines.forEach((l, i) => {
    if (l.length !== REELS || !l.every((r) => Number.isInteger(r) && r >= 0 && r < ROWS))
      fail(`Lines: line ${i + 1} must have ${REELS} row indices in 0..${ROWS - 1} (got ${JSON.stringify(l)})`);
    const key = l.join(',');
    if (seen.has(key)) fail(`Lines: line ${i + 1} duplicates an earlier line (${key})`);
    seen.add(key);
  });

  // Base reel strips
  const baseReels = raw.baseReels.map((s, r) => {
    const name = `Reel${r + 1}`;
    if (s.length < ROWS) fail(`${name}: only ${s.length} stops`);
    return s.map((sym, i) => {
      if (!(sym in symbolId)) fail(`${name} stop ${i + 1}: unknown symbol ${sym}`);
      if (sym === 'CL' && r !== 0) fail(`${name} stop ${i + 1}: CL may appear on Reel1 only`);
      return symbolId[sym] ?? -1;
    });
  });
  if (raw.baseReels[0] && !raw.baseReels[0].includes('CL')) fail('Reel1: contains no CL');
  if (!raw.baseReels.some((s) => s.includes('MB'))) fail('Base reels: contain no MB');

  // Jackpots
  const bet = settings['Bet'];
  const jackpotIndex: Record<string, number> = {};
  const jackpots: Jackpot[] = raw.jackpots.map((j, i) => {
    if (j.name in jackpotIndex) fail(`Jackpot: duplicate ${j.name}`);
    jackpotIndex[j.name] = i;
    if (!isPosInt(j.reset)) fail(`Jackpot ${j.name}: reset must be a positive integer`);
    if (j.type !== 'Static' && j.type !== 'Progressive') fail(`Jackpot ${j.name}: type must be Static or Progressive (got ${j.type})`);
    const progressive = j.type === 'Progressive';
    // Increment in centicredits per spin = bet × 100 × pct / 100 = bet × pct.
    const incExact = bet * j.incrementPct;
    const incrementCenti = Math.round(incExact);
    if (!(j.incrementPct >= 0)) fail(`Jackpot ${j.name}: increment % must be ≥ 0`);
    else if (Math.abs(incExact - incrementCenti) > 1e-9) fail(`Jackpot ${j.name}: ${j.incrementPct}% of ${bet} cr is not a whole centicredit`);
    if (!progressive && j.incrementPct !== 0) fail(`Jackpot ${j.name}: static jackpots cannot have an increment`);
    return { name: j.name, progressive, resetCenti: j.reset * 100, incrementCenti: progressive ? incrementCenti : 0 };
  });
  for (const n of BASE_ONLY_JACKPOTS) if (!(n in jackpotIndex)) fail(`Jackpot: ${n} missing`);

  // Prize tables
  function prizeTable(label: string, rows: { entry: Entry; weight: number }[], allowJackpots: boolean, banned: string[]) {
    const items: Prize[] = rows.map(({ entry }, i) => {
      if (typeof entry === 'number') {
        if (!isPosInt(entry)) fail(`${label} row ${i + 1}: credit value must be a positive integer (got ${entry})`);
        return { kind: 'credits', credits: entry };
      }
      if (!allowJackpots) fail(`${label} row ${i + 1}: must be a credit value (got ${entry})`);
      else if (!(entry in jackpotIndex)) fail(`${label} row ${i + 1}: unknown jackpot ${entry}`);
      else if (banned.includes(entry)) fail(`${label} row ${i + 1}: ${entry} is only available in the base game`);
      return { kind: 'jackpot', jackpot: jackpotIndex[entry] ?? -1 };
    });
    return weighted(label, items, rows.map((r) => r.weight));
  }
  const mbBase = prizeTable('MBPay Base', raw.mbBase, true, []);
  const mbBonus = prizeTable('MBPay Bonus', raw.mbBonus, true, BASE_ONLY_JACKPOTS);
  const coinPay = prizeTable('Coin Pay', raw.coinPay.map((r) => ({ entry: r.credits, weight: r.weight })), false, []);

  // Gem colours
  const colorRows = GEM_COLORS.map((name) => raw.gemColors.find((c) => c.name === name));
  GEM_COLORS.forEach((name, i) => { if (!colorRows[i]) fail(`Gem Color: no row for ${name}`); });
  for (const c of raw.gemColors) if (!(GEM_COLORS as readonly string[]).includes(c.name)) fail(`Gem Color: unknown colour ${c.name} (expected ${GEM_COLORS.join(', ')})`);
  const gemColor = weighted('Gem Color', GEM_COLORS.map((_, i) => i), colorRows.map((c) => c?.weight ?? 0));

  // Pot trigger (without the collector) for 1..15 gems of a colour
  const maxGems = REELS * ROWS;
  const potTrigger: Chance[] = new Array(maxGems + 1).fill(null);
  for (const { count, yes, no } of raw.potTrigger) {
    if (!Number.isInteger(count) || count < 1 || count > maxGems) { fail(`Pot Trigger: count ${count} outside 1..${maxGems}`); continue; }
    if (potTrigger[count]) fail(`Pot Trigger: duplicate row for ${count}`);
    potTrigger[count] = chance(`Pot Trigger ${count}`, yes, no);
  }
  potTrigger[0] = { yes: 0, total: 1 };
  for (let n = 1; n <= maxGems; n++) if (!potTrigger[n]) fail(`Pot Trigger: no row for ${n} gems`);

  // Cash Collect strips, power-ups and start
  const startSize = settings['CC Start Size'];
  if (startSize > CC_SIZE) fail(`Setting "CC Start Size" must be at most ${CC_SIZE}`);
  const ccStrips: number[][] = [];
  for (let size = startSize; size <= CC_SIZE; size++) {
    const s = raw.ccStrips[String(size)];
    const label = `CC Strip ${size}x${size}`;
    if (!s || s.length === 0) { fail(`${label}: missing or empty`); continue; }
    ccStrips[size] = s.map((sym, i) => {
      if (!(sym in CC_SYMBOLS)) fail(`${label} stop ${i + 1}: must be MB1, MB2 or BL (got ${sym})`);
      return CC_SYMBOLS[sym] ?? CC_BLANK;
    });
  }
  const powerUps = raw.powerUps.slice();
  let prevGems = 0;
  let prevSize = startSize;
  powerUps.forEach((p, i) => {
    const label = `CC Power Up row ${i + 1}`;
    if (!isPosInt(p.gems) || p.gems <= prevGems) fail(`${label}: gem thresholds must be positive and increasing`);
    if (!isPosInt(p.size) || p.size !== prevSize + 1) fail(`${label}: each power-up must grow the collector by one (expected size ${prevSize + 1}, got ${p.size})`);
    if (!isNonNegInt(p.spins)) fail(`${label}: spins must be a non-negative integer`);
    prevGems = p.gems;
    prevSize = p.size;
  });
  if (prevSize !== CC_SIZE) fail(`CC Power Up: the last power-up must reach ${CC_SIZE}x${CC_SIZE} (reaches ${prevSize}x${prevSize})`);

  // Modifiers
  const spinCoin = yesNo('Spin Coin', raw.spinCoin);
  const spinCoinAward = weighted('Spin Coin Award', raw.spinCoinAward.map((r, i): Prize => {
    if (!isPosInt(r.spins)) fail(`Spin Coin Award row ${i + 1}: spins must be a positive integer`);
    return { kind: 'spins', spins: r.spins };
  }), raw.spinCoinAward.map((r) => r.weight));
  const dGem = raw.doubleChance.find((d) => d.kind === 'Gem');
  const dCoin = raw.doubleChance.find((d) => d.kind === 'Coin');
  if (!dGem || !dCoin || raw.doubleChance.length !== 2) fail('Double Chance: needs exactly a Gem row and a Coin row');
  const doubleGem = chance('Double Chance Gem', dGem?.yes ?? 0, dGem?.no ?? 1);
  const doubleCoin = chance('Double Chance Coin', dCoin?.yes ?? 0, dCoin?.no ?? 1);
  const throwChance = yesNo('Throw Chance', raw.throwChance);
  const throwCount = weighted('Throw Count', raw.throwCount.map((r, i) => {
    if (!isPosInt(r.count)) fail(`Throw Count row ${i + 1}: count must be a positive integer`);
    return r.count;
  }), raw.throwCount.map((r) => r.weight));

  if (problems.length) throw new ConfigError(problems);

  return {
    sourceFile: raw.source.file,
    sourceSha256: raw.source.sha256,
    reels: REELS,
    rows: ROWS,
    symbols,
    symbolId,
    wild: symbolId['WW'],
    collector: symbolId['CL'],
    gem: symbolId['MB'],
    linePay,
    lines,
    baseReels,
    gemColor,
    potTrigger,
    mbBase,
    mbBonus,
    coinPay,
    ccSize: CC_SIZE,
    ccStrips,
    ccStartSize: startSize,
    ccStartSpins: settings['CC Start Spins'],
    powerUps,
    spinCoin,
    spinCoinAward,
    doubleGem,
    doubleCoin,
    throwChance,
    throwCount,
    jackpots,
    majorJackpot: jackpotIndex['Major'],
    grandJackpot: jackpotIndex['Grand'],
    bet,
    denomCents: settings['Denomination Cents'],
  };
}
