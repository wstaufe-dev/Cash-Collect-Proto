# Cash-Collect-Proto

A Cash Collect slot prototype built on a shared math engine (a separate package from the Golden Fortune prototype; based on its template). The playable game (PixiJS) and the Monte Carlo simulator both call the same presentation-free
engine, so a reported return can't drift from what the player sees.

```
math/CashCollect.xlsm            math workbook with macro buttons (source of truth for data)
math/CashCollect.xlsx            the same workbook without macros
math/cashcollect.config.json     raw export of the workbook (generated, committed)
docs/RULES.md                 game rules the engine implements
docs/research/                research notes and the original design draft
tools/export-config.ts        Excel → JSON exporter
web/                          PixiJS game (presentation adapter over the shared engine)
src/engine/                   shared engine: config loader, RNG, evaluation, round transaction
src/sim/                      simulator, exact base-game analysis, statistics
test/                         unit, scenario, invariant and parity tests
```

## Commands

```sh
npm install                 # .npmrc sets legacy-peer-deps (works around an npm resolver bug)
npm run export-config       # after editing the workbook: validate and re-export JSON
npm test                    # engine, simulator and parity tests (a few seconds)
npm run typecheck
npm run sim -- --rounds 10000000 [--seed N] [--workers 4]
npm run dev                 # play at http://localhost:5173 (Space = spin/skip, D = debug panel)
npm run build               # static build in dist/
```

**The math is placeholder** until the designer's numbers arrive (about 96%
RTP, Cash Collect about 1 in 78). The simulator report opens with a **Game Component Summary** (RTP%, odds as
paid spins per award, average pay in credits and hit rate% for the base game,
the bonus, the full game and each feature and jackpot) and three
**payloading** tables (base game, bonus, full game): win-size bins from
0–0.5× to 300×+ bet, each with its share of that component's RTP and of its
occurrences. Odds and hit rates count paid spins; a feature row counts the
spins that triggered it, other rows the spins in which they paid. Below the
tables come exact base-game figures beside simulated ones, trigger
frequencies, feature statistics and volatility. It writes the full report to `reports/` (ignored by
git). Each run is seeded from the clock, so results differ run to run; the report
records the seed, and `--seed N` with the same workers and rounds replays a
run exactly. It also
writes the same report as tab-delimited text (`reports/sim-….txt`, copied to
`reports/sim-latest.txt`) for the Excel import.

## Windows tools (no command line)

Double-click files in the project folder:

| File | What it does |
|---|---|
| `Setup.bat` | One time (and after updating the project): checks Node.js and installs packages. |
| `Export Math Config.bat` | Writes `math/cashcollect.config.json` from the saved workbook. Save in Excel first; the workbook can stay open. A running prototype reloads by itself. |
| `Run Simulation.bat` | Asks for rounds and seed, then simulates the exported math. |
| `Import Sim Results.bat` | Loads `reports/sim-latest.txt` into the workbook's **Sim Results** tab. To load an older report, drag it from `reports/` onto this file. |
| `Play Prototype.bat` | Starts the game and opens it in your browser. Keep its window open while playing; close it to stop. |
| `Install Excel Tools.bat` | Optional: adds (or refreshes) the macro buttons and the Tools and Sim Results tabs in the workbook. Close Excel first. |

Typical loop: edit the math and save → `Export Math Config.bat` →
`Run Simulation.bat` → `Import Sim Results.bat` → `Play Prototype.bat`.

**How Import Sim Results works.** It runs Excel from outside the workbook, so
it works where IT policy blocks workbook macros. If the workbook is open in
Excel, it fills in the Sim Results tab there and you save it yourself.
Otherwise it opens the workbook hidden, fills in the tab, saves and closes it.
If the workbook is open in a way it can't reach (for example read-only),
it stops with a message and changes nothing.

### Optional: macro buttons in the workbook

If macros are allowed on your computer, `Install Excel Tools.bat` also adds
buttons to a **Tools** tab that do the same as the batch files:

| Button | What it does |
|---|---|
| Export Math Config | Saves the workbook and writes `math/cashcollect.config.json`. |
| Import Sim Results | Loads `reports/sim-latest.txt` into the **Sim Results** tab. |
| Import Other Results… | Loads an older report you pick from `reports/`. |

Some company computers block what these macros do, and a button then stops
with a "Permission denied" error. Use the batch files instead; they need no
macros.

### First-time setup

1. Install Node.js (LTS) from https://nodejs.org with the default options.
2. **Before extracting a downloaded zip**, right-click it → Properties →
   tick **Unblock** → OK. Otherwise Windows warns about the `.bat` files (and
   Excel blocks the optional macros).
3. Prefer a folder outside OneDrive (e.g. `C:\work\Cash-Collect-Proto`). OneDrive
   slows down `npm install` and can lock files.
4. Double-click `Setup.bat`.

### Adding the macro buttons to the workbook (optional, once)

The macro code lives in `tools/excel/ProtoTools.bas`, so changes to it can be
reviewed in git.

**Automatic:** close Excel and double-click `Install Excel Tools.bat`. It
opens the workbook in a hidden Excel, imports the macros, adds the **Tools**
and **Sim Results** tabs, and saves `math/CashCollect.xlsm`. It needs Excel's
"Trust access to the VBA project object model" setting; if that is off, it
offers to turn it on only while it runs. Run it again after `ProtoTools.bas`
changes to refresh the macros in the `.xlsm`. Then do step 5 below.

**By hand:**

1. Open `math/CashCollect.xlsx` in Excel.
2. Press **Alt+F11** to open the VBA editor → **File → Import File…** →
   choose `tools\excel\ProtoTools.bas`. Close the VBA editor.
3. Press **Alt+F8**, choose **InstallToolButtons**, click **Run**. This adds
   the **Tools** tab with the buttons.
4. **File → Save As** → type **Excel Macro-Enabled Workbook (*.xlsm)** →
   save as `math/CashCollect.xlsm`.
5. Commit `CashCollect.xlsm`. The exporter uses the `.xlsm` whenever it
   exists, so edit the math there; the `.xlsx` is kept as a copy without
   macros. If you change the math, update both or tell Claude which one is
   current.

If Excel shows "Microsoft has blocked macros", unblock the file (step 2 of
the first-time setup) or add the project folder under **File → Options →
Trust Center → Trust Center Settings → Trusted Locations**. The exporter
finds the math by its `Symbols` header, so the Tools and Sim Results tabs can
be in any order.

## Engine contract

- **Data:** `loadConfig(raw)` validates the exported data and returns a typed
  config. It reports every problem at once, and the exporter refuses to write
  an invalid workbook.
- **Round transaction:** `playRound(cfg, state, rng)` takes the 80 cr wager,
  adds the progressive contributions, and plays the base spin and any Cash
  Collect bonus to completion. It returns ordered semantic events and a win
  breakdown.
- **Settlement:** `settleRound(state, result)` credits the win. It rejects a
  stale or duplicate result.
- **Random numbers:** a `RandomSource` only supplies uint32 values. The engine
  turns them into choices itself (unbiased `randInt`, cumulative weighted
  tables).
  - `MersenneTwister` (MT19937) is for simulation and seeded replay. The
    simulator seeds it from the clock unless given `--seed`.
  - `CryptoRandom` is for live play.
  - `ScriptedRandom` and `RecordingRandom` are for tests and transcripts.
- **Units:** awards are whole credits. Progressive meters are kept in
  centicredits.

## Playable game

The game in `web/` reuses the Golden Fortune placeholder art (drawn in code),
laid out in portrait (720 × 1280 design size): five jackpot meters at the top,
three coloured pots above the reels, and the reels at the bottom.

- **Base game:** gems land in green, blue, red or tri-colour, each with its
  value, and send sparks into the pot of their colour. The jade 聚 COLLECT
  symbol lands on reel 1 only.
- **Cash Collect:** a 5 × 5 grid whose bottom three rows sit over the reels.
  The gold frame is the collector; it slides to every gem and grows at each
  power-up. Coins outside the frame when the cells stop are dimmed and lost.
  The panel above shows the active pots, the power-up bar, spins left and the
  running total. The player presses SPIN to start each bonus spin.

**Using real art.** List image files in `web/public/assets/manifest.json`.
Any symbol you leave out keeps its placeholder.

```json
{ "symbols": { "M1": "symbols/m1.png", "CL": "symbols/collector.png" },
  "coin": "symbols/coin.png", "gems": { "Green": "symbols/gem-green.png", "Diamond": "symbols/diamond.png" },
  "emptyCell": "symbols/empty.png" }
```

Images are cell-sized (136 × 112 design pixels) and are referenced relative to
`web/public/assets/`. Gem and coin faces are plain; values are drawn on top.

**Debug panel** (⚙ or the D key). Each scenario sets up the next spin.
- **Forced scenarios:** collector + gems (a normal trigger), More Spins only,
  Doubles only, Throw only, all three pots, a big line win. The pot scenarios
  start the bonus with exactly those pots; the bonus then plays normally.
- **Presentation:** turbo.
- **Random numbers:** seeded or live.
- **Credits:** add 10,000 or 100,000.
- **Session and last round:** session RTP and the last round's breakdown, with
  a download of the round transcript.

## Public hosting (GitHub Pages)

`.github/workflows/pages.yml` runs the tests, builds the game and publishes
`dist/` to GitHub Pages on every push. To set it up the first time, open the
repository's **Settings → Pages** and set **Source** to **GitHub Actions**.
After that, the game is at `https://wstaufe-dev.github.io/Cash-Collect-Proto/`.
On a free GitHub plan, Pages needs the repository to be public.
