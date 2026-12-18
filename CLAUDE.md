# Project notes for Claude

This is the **Cash Collect** prototype. It started as a copy of the Golden
Fortune template (repo `wstaufe-dev/Claude-Proto`) but is a separate package:
never copy its math, art or files into that repo or back, and never publish
to the Golden Fortune artifact from here. Tooling fixes that both games need
are copied by hand between the two repos.

## Keep the hosted game up to date

The playable game is published as a private artifact:
https://claude.ai/artifact/8p7f8P2cuThg9kEkJqt1v5

It can also be public on GitHub Pages at https://wstaufe-dev.github.io/Cash-Collect-Proto/,
deployed by `.github/workflows/pages.yml` on every push to `main` (Pages must
be enabled in the repo settings; on a free plan the repo must be public).

After any change that affects the game (math workbook, engine, presentation, art):

1. `npm run export-config` if the workbook changed
2. `npm test` and `npm run typecheck`
3. `npm run build:artifact` (writes `dist-artifact/cash-collect.html`)
4. Republish that file to the URL above (Artifact publish with `url` set to it;
   read it first if this conversation hasn't published or read it yet)
5. Commit and push

Do this without being asked, and tell the user it was republished.

## Working rules

- Math data lives in `math/CashCollect.xlsm`; rules in `docs/RULES.md`. Keep both in sync.
  `math/CashCollect.xlsx` is kept at the designer's request as a copy without
  macros. The exporter reads the `.xlsm` when both exist; when the math
  changes, keep the `.xlsx` matching (check by exporting both and comparing).
  The workbook's numbers are placeholders until the designer supplies the math.
- The `.xlsm` holds the Excel tool macros (source: `tools/excel/ProtoTools.bas`).
  Edit it only with a tool that keeps the VBA project (e.g. openpyxl with
  `keep_vba=True`); ExcelJS drops macros, so never write the workbook back with
  ExcelJS. The designer's laptop blocks the macros ("Permission denied"), so the
  batch files `Export Math Config.bat` and `Import Sim Results.bat` are the
  main way to export and import; keep them working.
- The `.bat`, `.bas` and `.ps1` files must keep CRLF line endings
  (`.gitattributes` marks them `-text`).
- All award logic belongs in `src/engine/`; `web/` only animates engine events.
- The game's design decisions are recorded in `docs/RULES.md`.
- Never put another studio's game, studio, character, symbol or feature names,
  concept documents or screenshots into this repository (files, commit
  messages or branch names). Use original names.
