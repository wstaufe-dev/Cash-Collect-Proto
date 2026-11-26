# Session log

## 2026-11-26 — Research kickoff

**Asked:** start a second prototype for a different slot mechanic. Review
Aristocrat's Spooky Link: Yo Yeti (videos, rules, other online information)
and summarise the game flow, presentation and Cash Collect rules. The bonus
is based on Mo Mummy with three pot modifiers added. Don't modify existing
files; keep the session details in new Markdown files. Art and math come
later; for now, define the game logic together.

**Done:**
- Researched Spooky Link (Go Ghost, Mo' Mummy, Yo Yeti), Mo Mummy and
  Mo Mo Mo Mummy. Findings are in `RESEARCH.md`.
- Drafted the v3 bonus rules and 11 open questions in `GAME_LOGIC_DRAFT.md`.
- No existing file was changed. The v2 game, workbook and artifact were not
  touched or republished.

**Limits:** the cloud environment's network policy blocked page fetches, so
the research relies on web search summaries. No videos were watched.
Allowing the sites (or pasting rule screens or video notes) would let us
check the details.

**Next:** the designer answers the open questions, especially Q1 (pot
behaviour), Q6 (collector movement) and Q8 (the third pot). Then the math
and art instructions follow.

## 2026-11-26 (later) — Research round 2

**Asked:** could the environment allow YouTube and the research sites? Then:
re-read the pages and update the research.

**Done:**
- Created a personal cloud environment, "Claude-Proto research", allowing
  YouTube and 17 slot rule and review sites. The Default environment is
  unchanged. YouTube still blocks this machine with a Google traffic check,
  and SlotCatalog, Slots Temple and Hard Rock Bet refuse automated readers.
- Read the Aristocrat, GGB, casinos.com, SweepsKings, FanDuel, Royal River
  and GambleMap pages and rewrote `RESEARCH.md` (see its §8).
- Revised `GAME_LOGIC_DRAFT.md`:
  - The third pot is the snowball throw.
  - Diamonds are collected anywhere; coins only inside the zone.
  - There is a power-up bar.
  - The open questions were updated.

**Next:** the designer answers the open questions, especially Q5 and Q6
(zone placement and stray coins) and Q7 (snowball rules). Screenshots of
the machine's help screens would settle most of them.

## 2026-11-26 (later) — Design decisions and first build

**Decided by the designer** (answers to the draft's open questions):
- Pots keep no state between spins. Triggers: collector symbol on reel 1 with
  gems, or gems alone via a per-pot draw on a gem-count table.
- No coins in the base game: money balls became gems, coloured 10/10/10/1
  (Green, Blue, Red, Tri). Gems land on all reels; the collector on reel 1 only.
- Trigger gems map to the bottom three rows of the 5 × 5 grid. The collector
  starts anywhere and first collects the trigger gems.
- Coins outside the collector are dimmed as soon as the cells stop, and lost.
- The third pot throws snowballs that become gems at random cells (1 spin in 3
  on average), collected like any gem.
- More Spins puts +1/+2/+3 (spins only, weighted) on coins. Doubles uses a
  chance table and splits items as they land.
- Cash Collect only: no scatter, free games or jackpot pick.
- Jackpots on gems only. Grand and Major only from base game gems; Major
  resets at $1,000; new static Maxi at $100. Names kept.
- Bonus strips: one per collector size (2×2, 3×3, 4×4, 5×5), MB1 = gem,
  MB2 = coin, unweighted. Two MB tables: base (with Grand/Major) and bonus.
- Power-ups 5/9/12 gems → 3×3/4×4/5×5 with +3/+2/+1 spins; 5 starting spins.
- Separate repository and package (`Cash-Collect-Proto`), reusing the
  Golden Fortune art.

**Built:** `docs/RULES.md` (supersedes `GAME_LOGIC_DRAFT.md`), the workbook
with placeholder math (~96% RTP, bonus ~1 in 78), engine, exporter,
simulator with exact pot-pop figures, tests, and the playable game.

**Next:** the designer's math and art.
