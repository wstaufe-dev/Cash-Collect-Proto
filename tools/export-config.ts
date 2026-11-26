/**
 * Excel → raw JSON exporter.
 *
 * Reads the math workbook, pulls each table out by its header, and writes
 * a RawConfig JSON file. It does no interpretation beyond reading cells:
 * every rule check and normalisation lives in src/engine/config.ts
 * (loadConfig), so the game and the simulator validate the same way.
 *
 * Usage: npm run export-config [-- <workbook> <out.json>]
 *
 * The workbook defaults to math/CashCollect.xlsm (the macro-enabled copy with
 * the Excel tool buttons) if it exists, otherwise math/CashCollect.xlsx.
 * The math sheet is the one with a "Symbols" header in row 1, so other tabs
 * (Tools, Sim Results) can sit anywhere in the workbook.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import ExcelJS from 'exceljs';
import { loadConfig, type RawConfig } from '../src/engine/config.ts';

const defaultWorkbook = existsSync('math/CashCollect.xlsm') ? 'math/CashCollect.xlsm' : 'math/CashCollect.xlsx';
const [xlsxPath = defaultWorkbook, outPath = 'math/cashcollect.config.json'] = process.argv.slice(2);

type Cell = string | number | null;

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(xlsxPath);
/** True if row 1 of the sheet has a cell reading exactly "Symbols". */
function isMathSheet(sheet: ExcelJS.Worksheet): boolean {
  let found = false;
  sheet.getRow(1).eachCell((c) => { if (typeof c.value === 'string' && c.value.trim() === 'Symbols') found = true; });
  return found;
}
const mathSheets = wb.worksheets.filter(isMathSheet);
if (mathSheets.length !== 1) {
  throw new Error(`${xlsxPath}: expected exactly one sheet with a "Symbols" header in row 1, found ${mathSheets.length}` +
    ` (sheets: ${wb.worksheets.map((w) => w.name).join(', ')})`);
}
const ws = mathSheets[0];

function cell(row: number, col: number): Cell {
  const v = ws.getCell(row, col).value;
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' || typeof v === 'string') return typeof v === 'string' ? v.trim() : v;
  if (typeof v === 'object' && 'result' in v) return (v.result as Cell) ?? null; // formula
  throw new Error(`Unsupported cell value at R${row}C${col}: ${JSON.stringify(v)}`);
}

/** Column index of the header cell in row 1 whose text equals `header` (must be unique). */
function headerCol(header: string): number {
  const hits: number[] = [];
  for (let c = 1; c <= ws.columnCount; c++) if (cell(1, c) === header) hits.push(c);
  if (hits.length !== 1) throw new Error(`Header "${header}" found ${hits.length} times in row 1 (expected 1)`);
  return hits[0];
}

function hasHeader(header: string): boolean {
  for (let c = 1; c <= ws.columnCount; c++) if (cell(1, c) === header) return true;
  return false;
}

/** One column below a header, read until the first blank cell. */
function column(col: number): Cell[] {
  const out: Cell[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const v = cell(r, col);
    if (v === null) break;
    out.push(v);
  }
  return out;
}

/** A table starting at `header`, `width` columns wide, read until its first column is blank. */
function table(header: string, width: number): Cell[][] {
  const c0 = headerCol(header);
  const rows: Cell[][] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    if (cell(r, c0) === null) break;
    rows.push(Array.from({ length: width }, (_, i) => cell(r, c0 + i)));
  }
  return rows;
}

const str = (v: Cell) => String(v);
const num = (v: Cell) => (typeof v === 'number' ? v : Number.NaN);
const entry = (v: Cell) => (typeof v === 'number' ? v : str(v));

// The base reel and line tables both use "Reel1".."Reel5" headers, so base reels are located via ReelStop.
const reelStopCol = headerCol('ReelStop');

const raw: RawConfig = {
  source: { file: basename(xlsxPath), sha256: createHash('sha256').update(readFileSync(xlsxPath)).digest('hex') },
  symbols: column(headerCol('Symbols')).map(str),
  pays: table('Pays', 4).map(([s, p3, p4, p5]) => ({ symbol: str(s), pays: [num(p3), num(p4), num(p5)] })),
  lines: table('Lines', 6).map((r) => r.slice(1).map(num)),
  baseReels: [1, 2, 3, 4, 5].map((i) => column(reelStopCol + i).map(str)),
  gemColors: table('Gem Color', 2).map(([n, w]) => ({ name: str(n), weight: num(w) })),
  potTrigger: table('Pot Trigger', 3).map(([n, y, no]) => ({ count: num(n), yes: num(y), no: num(no) })),
  mbBase: table('MBPay Base', 2).map(([e, w]) => ({ entry: entry(e), weight: num(w) })),
  mbBonus: table('MBPay Bonus', 2).map(([e, w]) => ({ entry: entry(e), weight: num(w) })),
  coinPay: table('Coin Pay', 2).map(([c, w]) => ({ credits: num(c), weight: num(w) })),
  ccStrips: Object.fromEntries([2, 3, 4, 5].filter((n) => hasHeader(`CC Strip ${n}x${n}`))
    .map((n) => [String(n), column(headerCol(`CC Strip ${n}x${n}`)).map(str)])),
  powerUps: table('CC Power Up', 3).map(([g, s, sp]) => ({ gems: num(g), size: num(s), spins: num(sp) })),
  spinCoin: table('Spin Coin', 2).map(([o, w]) => ({ outcome: str(o), weight: num(w) })),
  spinCoinAward: table('Spin Coin Award', 2).map(([s, w]) => ({ spins: num(s), weight: num(w) })),
  doubleChance: table('Double Chance', 3).map(([k, y, no]) => ({ kind: str(k), yes: num(y), no: num(no) })),
  throwChance: table('Throw Chance', 2).map(([o, w]) => ({ outcome: str(o), weight: num(w) })),
  throwCount: table('Throw Count', 2).map(([c, w]) => ({ count: num(c), weight: num(w) })),
  jackpots: table('Jackpot', 4).map(([n, r, inc, t]) => ({
    name: str(n), reset: num(r), incrementPct: num(inc), type: str(t) as RawConfig['jackpots'][number]['type'],
  })),
  settings: Object.fromEntries(table('Setting', 2).map(([k, v]) => [str(k), num(v)])),
};

// Validate before writing, so a bad workbook never produces a config file.
const cfg = loadConfig(raw);
writeFileSync(outPath, JSON.stringify(raw, null, 2) + '\n');
console.log(`Wrote ${outPath} from ${xlsxPath} (sha256 ${raw.source.sha256.slice(0, 12)}…)`);
console.log(`  ${cfg.symbols.length} symbols, ${cfg.lines.length} lines, base reels ${cfg.baseReels.map((r) => r.length).join('/')}, ` +
  `CC strips ${cfg.ccStrips.map((s, i) => (s ? `${i}x${i}:${s.length}` : '')).filter(Boolean).join(' ')}, ${cfg.jackpots.length} jackpots`);
