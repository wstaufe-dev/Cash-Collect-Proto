/**
 * Monte Carlo simulator.
 *
 *   npm run sim -- [--rounds 10000000] [--seed N] [--workers N] [--config math/cashcollect.config.json]
 *
 * Without --seed, the seed comes from the clock, so every run differs. The
 * report records the seed; pass it back with --seed (and the same --workers
 * and --rounds) to replay a run exactly. Each worker runs its own
 * MersenneTwister stream (seed, workerIndex).
 * Writes a JSON report and a tab-delimited text report to reports/, and
 * copies the text report to reports/sim-latest.txt for the Excel import.
 */
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import { exactBase } from './exact.ts';
import { DEFAULT_CONFIG, loadConfigFile } from './load.ts';
import { POTS, clockSeed } from '../engine/index.ts';
import { componentDefs, merge, type Stats } from './stats.ts';
import { componentTable, payloadTable, printTable, tableRows, type Table } from './summary.ts';

const args = new Map<string, string>();
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) args.set(argv[i].replace(/^--/, ''), argv[i + 1]);
const rounds = Number(args.get('rounds') ?? 10_000_000);
const seedArg = args.get('seed');
if (seedArg !== undefined && !/^\d+$/.test(seedArg)) throw new Error('--seed must be a whole number (0 to 4294967295)');
const seed = seedArg === undefined ? clockSeed() : Number(seedArg) >>> 0;
const seedSource = seedArg === undefined ? 'from the clock' : 'chosen';
const workers = Math.max(1, Math.min(Number(args.get('workers') ?? availableParallelism()), rounds));
const configPath = args.get('config') ?? DEFAULT_CONFIG;
if (!Number.isInteger(rounds) || rounds <= 0) throw new Error('--rounds must be a positive integer');

const cfg = loadConfigFile(configPath);
const exact = exactBase(cfg);
const t0 = performance.now();
let done = 0;
const tick = setInterval(() => {
  const s = (performance.now() - t0) / 1000;
  process.stderr.write(`\r  ${(done / 1e6).toFixed(1)}M / ${(rounds / 1e6).toFixed(1)}M rounds  ${(done / s / 1e6).toFixed(2)}M/s   `);
}, 1000);

const parts = await Promise.all(
  Array.from({ length: workers }, (_, w) => {
    const n = Math.floor(rounds / workers) + (w < rounds % workers ? 1 : 0);
    return new Promise<Stats>((resolve, reject) => {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), {
        workerData: { configPath, seed, stream: w, rounds: n },
        execArgv: ['--import', 'tsx'],
      });
      worker.on('message', (m: { type: string; n?: number; stats?: Stats }) => {
        if (m.type === 'progress') done += m.n!;
        else if (m.type === 'done') resolve(m.stats!);
      });
      worker.on('error', reject);
      worker.on('exit', (code) => { if (code !== 0) reject(new Error(`worker ${w} exited with code ${code}`)); });
    });
  }),
);
clearInterval(tick);
process.stderr.write('\r' + ' '.repeat(60) + '\r');
const secs = (performance.now() - t0) / 1000;
const s = parts.reduce(merge);

// ---------- report ----------
const N = s.rounds;
const bet = cfg.bet;
const rtp = s.won / s.wagered;
const meanX = s.won / N / bet;
const sdX = Math.sqrt(Math.max(0, s.sumSq / N / (bet * bet) - meanX * meanX));
const ci = (1.96 * sdX) / Math.sqrt(N);
const pct = (x: number, d = 3) => `${(x * 100).toFixed(d)}%`;
const oneIn = (hits: number, of = N) => (hits ? `1 in ${fmt(of / hits)}` : `none in ${fmt(of)}`);
const fmt = (x: number) => (x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(2));
const int = (x: number) => x.toLocaleString('en-US');
const pad = (t: string, n: number) => t.padEnd(n);

// Every report line goes to the console and, as Section / Item / columns, to the text report.
const tsv: string[][] = [];
let section = 'RUN';
const heading = (title: string) => { console.log(`\n${title}`); section = title; };
const row = (label: string, ...cols: string[]) => {
  console.log('  ' + pad(label, 26) + cols.map((c) => c.padStart(16)).join(''));
  tsv.push([section, label.trim(), ...cols]);
};
const note = (text: string, ...cols: string[]) => { console.log(text); tsv.push([section, text.trim().replace(/:$/, ''), ...cols]); };

console.log(`\n${cfg.sourceFile}  (sha256 ${cfg.sourceSha256.slice(0, 12)}…)  seed ${seed} (${seedSource}), ${workers} workers`);
console.log(`${fmt(N)} rounds in ${secs.toFixed(1)} s (${(N / secs / 1e6).toFixed(2)}M rounds/s), bet ${bet} cr`);
tsv.push(['Section', 'Item', 'Value', 'Value 2']);
tsv.push([section, 'Date', new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC']);
tsv.push([section, 'Config file', cfg.sourceFile], [section, 'Config sha256', cfg.sourceSha256]);
tsv.push([section, 'Rounds', String(N)], [section, 'Seed', String(seed)], [section, 'Seed source', seedSource], [section, 'Generator', 'MT19937 Mersenne Twister'], [section, 'Workers', String(workers)]);
tsv.push([section, 'Seconds', secs.toFixed(1)], [section, 'Bet (cr)', String(bet)]);

// ---------- summary tables ----------
const tables: Table[] = [
  componentTable(componentDefs(cfg), s.compWin, s.compAwards, N, bet),
  payloadTable('Base Game Payloading', s.basePayCount, s.basePayWin),
  payloadTable('Bonus Payloading', s.bonusPayCount, s.bonusPayWin),
  payloadTable('Full Game Payloading', s.fullPayCount, s.fullPayWin),
];
for (const t of tables) printTable(t);
console.log('\n(Odds and hit rates count paid spins. Payloading bins are win ÷ bet: Min ≤ win < Max.)');

heading('RETURN TO PLAYER');
row('Total', pct(rtp), `± ${pct(ci)} (95%)`);
const src: [string, number, number | null][] = [
  ['Base lines', s.baseLines, exact.lineReturn],
  ['Cash Collect gems', s.ccGemCredits, null],
  ['Cash Collect coins', s.ccCoinCredits, null],
  ...cfg.jackpots.map((j, i) => [`${j.name} jackpot`, s.jackpotPaid[i], null] as [string, number, null]),
];
row('', 'simulated', 'exact');
for (const [label, amount, ex] of src) row(label, pct(amount / s.wagered), ex === null ? '' : pct(ex));

heading('FREQUENCIES');
row('', 'simulated', 'exact');
row('Any win', oneIn(s.hits), '');
row('Collector on reel 1', oneIn(s.collectorSpins), `1 in ${fmt(1 / exact.pCollector)}`);
row('Cash Collect trigger', oneIn(s.ccTriggers), `1 in ${fmt(1 / exact.pTrigger)}`);
row('  by collector', oneIn(s.ccByCollector), `1 in ${fmt(1 / exact.pTriggerCollector)}`);
row('  by pot draw', oneIn(s.ccByDraw), `1 in ${fmt(1 / exact.pTriggerDraw)}`);
POTS.forEach((name, p) => {
  const hits = s.comboCount.reduce((a, n, m) => a + (m & (1 << p) ? n : 0), 0);
  row(`${name} pot pops`, oneIn(hits), `1 in ${fmt(1 / exact.potProb[p])}`);
});
for (let i = 0; i < cfg.jackpots.length; i++) row(`${cfg.jackpots[i].name} hits`, oneIn(s.jackpotHits[i]), int(s.jackpotHits[i]));

heading('CASH COLLECT');
const cc = s.ccTriggers;
row('Avg award', cc ? `${(s.ccAward / cc / bet).toFixed(2)} × bet` : '-', 'incl. jackpots');
row('Avg spins played', cc ? (s.ccSpins / cc).toFixed(2) : '-');
row('Avg gems collected', cc ? (s.ccGems / cc).toFixed(2) : '-');
row('Avg coins collected', cc ? (s.ccCoinsCollected / cc).toFixed(2) : '-');
row('Avg coins lost', cc ? (s.ccCoinsLost / cc).toFixed(2) : '-');
row('Avg power-up spins', cc ? (s.ccPowerUpSpins / cc).toFixed(2) : '-');
row('Avg spin-coin spins', cc ? (s.ccSpinCoinSpins / cc).toFixed(2) : '-');
row('Avg doubles', cc ? (s.ccDoubles / cc).toFixed(2) : '-');
row('Throw fires per spin', s.throwSpins ? (s.throwFired / s.throwSpins).toFixed(4) : '-', 'Throw pot on');
row('Avg snowballs per throw', s.throwFired ? (s.throwGems / s.throwFired).toFixed(2) : '-');
note('  By pots popped:             bonus share   1 in        avg award', 'bonus share', 'frequency', 'avg award');
for (let m = 1; m < s.comboCount.length; m++) {
  const label = POTS.filter((_, p) => m & (1 << p)).join(' + ');
  const n = s.comboCount[m];
  const cols = [cc ? pct(n / cc, 2) : '-', n ? fmt(N / n) : '-', n ? `${(s.comboAward[m] / n / bet).toFixed(2)} × bet` : '-'];
  console.log('    ' + label.padEnd(24) + cols[0].padStart(14) + cols[1].padStart(12) + cols[2].padStart(16));
  tsv.push([section, `Pots ${label}`, ...cols, `exact 1 in ${fmt(1 / exact.comboProb[m])}`]);
}
note('  Final collector size:');
for (let k = cfg.ccStartSize; k <= cfg.ccSize; k++) row(`    ${k} × ${k}`, cc ? pct(s.ccFinalSize[k] / cc, 2) : '-', int(s.ccFinalSize[k]));

heading('VOLATILITY');
row('Std dev per round', `${sdX.toFixed(2)} × bet`);
row('Max round win', `${fmt(s.maxWin / bet)} × bet`, `${fmt(s.maxWin)} cr`);

mkdirSync('reports', { recursive: true });
const out = `reports/sim-${cfg.sourceSha256.slice(0, 8)}-seed${seed}-${N}.json`;
writeFileSync(out, JSON.stringify({
  config: { file: cfg.sourceFile, sha256: cfg.sourceSha256 }, seed, workers, seconds: secs,
  rtp, rtpCi95: ci, sdPerRoundX: sdX, exactBase: exact, stats: s,
}, null, 2));
const outTxt = out.replace(/\.json$/, '.txt');
// UTF-8 with a byte-order mark and Windows line endings, so Excel and Notepad read ×, ≥ and ± correctly.
// The summary tables first, each followed by a spacer row (two empty cells, so the Excel import keeps the gap).
const spacer = ['', ''];
const rows = [...tables.flatMap((t) => [...tableRows(t), spacer]), ...tsv];
writeFileSync(outTxt, '\uFEFF' + rows.map((r) => r.map((c) => c.replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\r\n') + '\r\n');
copyFileSync(outTxt, 'reports/sim-latest.txt');
console.log(`\nReport written to ${out}`);
console.log(`Text report written to ${outTxt} (copied to reports/sim-latest.txt for the Excel import)`);
