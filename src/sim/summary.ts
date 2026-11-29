/**
 * Summary tables for the simulation report: the Game Component Summary and
 * the payloading tables (win-size bins in multiples of the bet).
 *
 * Shared by both prototypes; each game's stats.ts says which components it
 * has and how a round's win splits between them.
 */

/** Payloading bins in × bet: [0, 0.5), [0.5, 1), … [300, ∞). */
export const PAYLOAD_BINS = [0, 0.5, 1, 2, 5, 10, 15, 25, 50, 75, 100, 150, 200, 300, Infinity] as const;
export const PAYLOAD_BIN_COUNT = PAYLOAD_BINS.length - 1;

/**
 * A row of the Game Component Summary.
 * - 'paid': an award is a round in which the component paid something.
 * - 'triggered': an award is a round in which the feature was triggered
 *   (even if it then paid nothing).
 */
export interface ComponentDef {
  name: string;
  counts: 'paid' | 'triggered';
}

/** Index of the payloading bin for a win of `win` credits at bet `bet`. */
export function binOf(win: number, bet: number): number {
  const x = win / bet;
  let k = 0;
  while (k < PAYLOAD_BIN_COUNT - 1 && x >= PAYLOAD_BINS[k + 1]) k++;
  return k;
}

export interface Table {
  title: string;
  header: string[];
  rows: string[][];
}

/** Rounded to 3 decimals, without trailing zeros (30.350 → 30.35). */
export const num3 = (x: number) => (Number.isFinite(x) ? String(Number(x.toFixed(3))) : 'INF');

/**
 * Game Component Summary. `win[i]` and `awards[i]` are totals over the run
 * for component i; `rounds` paid spins at `bet` credits each.
 */
export function componentTable(defs: ComponentDef[], win: number[], awards: number[], rounds: number, bet: number): Table {
  const wagered = rounds * bet;
  return {
    title: 'Game Component Summary',
    header: ['Component', 'RTP%', 'Odds (Paid Spins Per Award)', 'Average Pay (Credits)', 'Hit Rate%'],
    rows: defs.map((d, i) => [
      d.name,
      num3((win[i] / wagered) * 100),
      awards[i] ? num3(rounds / awards[i]) : '-',
      awards[i] ? num3(win[i] / awards[i]) : '-',
      num3((awards[i] / rounds) * 100),
    ]),
  };
}

/**
 * A payloading table: for each bin, its share of the component's total win
 * (RTP%) and of its occurrences (Hit Rate%). Both columns total 100.
 */
export function payloadTable(title: string, count: number[], win: number[]): Table {
  const n = count.reduce((a, b) => a + b, 0);
  const w = win.reduce((a, b) => a + b, 0);
  const rows = count.map((c, k) => [
    String(PAYLOAD_BINS[k]),
    PAYLOAD_BINS[k + 1] === Infinity ? 'INF' : String(PAYLOAD_BINS[k + 1]),
    w ? num3((win[k] / w) * 100) : '0',
    n ? num3((c / n) * 100) : '0',
  ]);
  rows.push(['Total', '', w ? '100' : '0', n ? '100' : '0']);
  return { title, header: ['Min', 'Max', 'RTP%', 'Hit Rate%'], rows };
}

/** Prints a table to the console with aligned columns. */
export function printTable(t: Table) {
  const all = [t.header, ...t.rows];
  const widths = t.header.map((_, c) => Math.max(...all.map((r) => (r[c] ?? '').length)));
  console.log(`\n${t.title}`);
  for (const r of all) console.log('  ' + r.map((cell, c) => (c === 0 ? cell.padEnd(widths[c]) : cell.padStart(widths[c]))).join('   '));
}

/** A table as tab-delimited rows: title, header, rows. */
export function tableRows(t: Table): string[][] {
  return [[t.title], t.header, ...t.rows];
}
