/**
 * Presentation adapter. Animates a RoundResult's events in order and shows
 * only values carried by those events; it never recalculates an outcome.
 */
import { POTS, TRI, type CcCollect, type CcItem, type CcMove, type GameConfig, type RoundResult } from '../../../src/engine/index.ts';
import { CC_Y, CELL_H, CELL_W, DESIGN_W, GRID_X, GRID_Y, money, POT_LABELS, ROWS } from '../art/theme.ts';
import type { Anim } from '../view/anim.ts';
import type { CcPanel } from '../view/CcPanel.ts';
import type { CcView } from '../view/CcView.ts';
import type { Banner, Hud, MessageBar, Meters } from '../view/chrome.ts';
import { itemLabel } from '../view/coins.ts';
import type { GridView } from '../view/GridView.ts';
import type { Particles } from '../view/Particles.ts';
import type { Pot } from '../view/Pot.ts';

export interface Views {
  grid: GridView;
  cc: CcView;
  panel: CcPanel;
  meters: Meters;
  message: MessageBar;
  banner: Banner;
  hud: Hud;
  pots: Pot[];
  particles: Particles;
}

export class Presenter {
  turbo = false;

  /**
   * @param waitForSpin Resolves when the player presses SPIN. Cash Collect waits
   *   for it before every bonus spin; `prompt` is shown under the grid meanwhile.
   */
  constructor(
    private readonly cfg: GameConfig,
    private readonly v: Views,
    private readonly anim: Anim,
    private readonly waitForSpin: (prompt: string) => Promise<void>,
  ) {}

  private get t() {
    return this.turbo || this.anim.skipping;
  }

  async present(result: RoundResult): Promise<void> {
    const { v, cfg } = this;
    v.meters.show(result.metersAtStart);
    v.hud.setWin(0);
    v.message.set('');

    let shown = 0;
    let ccTotal = 0;
    this.items.clear();
    for (const e of result.events) {
      if (e.type === 'ccStart') for (const i of e.items) this.items.set(i.id, i);
      if (e.type === 'ccSpin') for (const i of [...e.landed, ...e.thrown]) this.items.set(i.id, i);
    }
    const addWin = (n: number) => { shown += n; v.hud.setWin(shown); };

    for (const e of result.events) {
      switch (e.type) {
        case 'spin': {
          // Each gem sends sparks into its pot (a Tri gem into all three) as its reel stops.
          const flights: Promise<void>[] = [];
          const onReelStop = (reel: number) => {
            for (const g of e.gems) {
              if (Math.floor(g.cell / ROWS) !== reel) continue;
              const from = { x: GRID_X + reel * CELL_W + CELL_W / 2, y: GRID_Y + (g.cell % ROWS) * CELL_H + CELL_H / 2 };
              void v.grid.pulse([g.cell], 350);
              POTS.forEach((_, p) => {
                if (g.color !== p && g.color !== TRI) return;
                flights.push(v.particles.burst(from, v.pots[p].target, () => v.pots[p].absorb(), { turbo: this.t, count: 10 }));
              });
            }
          };
          await v.grid.spin(e.stops, e.gems, e.collectorLanded, this.t, onReelStop);
          await Promise.all(flights);
          if (e.lineWins.length) {
            addWin(e.lineTotal);
            v.message.set(`WIN ${money(e.lineTotal)}`);
            await v.grid.showLineWins(e.lineWins, this.t ? 400 : 1100);
          }
          if (e.pots.some(Boolean)) {
            const cells = e.gems.map((g) => g.cell);
            if (e.collectorLanded) cells.push(e.grid.slice(0, ROWS).findIndex((s) => s === cfg.collector));
            void v.grid.pulse(cells, this.t ? 400 : 1000);
            await Promise.all(v.pots.map((pot, p) => (e.pots[p] ? pot.pop() : Promise.resolve())));
          }
          v.grid.clearWins();
          break;
        }

        case 'ccStart': {
          this.anim.skipping = false;
          const names = POT_LABELS.filter((_, p) => e.pots[p]).join(' + ');
          await v.banner.show('CASH COLLECT', names, this.t ? 500 : 1500);
          v.grid.visible = false;
          for (const p of v.pots) p.visible = false;
          v.cc.reset(e.frame);
          v.cc.visible = true;
          v.panel.start(e.pots);
          v.panel.setSpins(cfg.ccStartSpins);
          v.panel.visible = true;
          v.message.set('');
          ccTotal = 0;
          await v.cc.place(e.items.map((i) => ({ cell: i.cell, label: itemLabel(cfg, i) })), this.t ? 20 : 80);
          await this.anim.wait(this.t ? 100 : 350);
          ccTotal = await this.gather(e.moves, ccTotal, e.meters);
          v.panel.setSpins(e.spinsLeft);
          break;
        }

        case 'ccSpin': {
          const before = e.spinsLeft - e.spinsAdded + 1;
          // The player starts every bonus spin.
          await this.waitForSpin(`PRESS SPIN · ${before} SPIN${before === 1 ? '' : 'S'} LEFT`);
          v.message.set('');
          v.panel.setSpins(before - 1);
          const labels = new Map(e.landed.map((i) => [i.cell, itemLabel(cfg, i)]));
          const byId = new Map(e.landed.map((i) => [i.id, i]));
          const lost = new Set(e.coinsLost.map((id) => byId.get(id)!.cell));
          await v.cc.spin(e.stripSize, e.stops, labels, lost, this.t);

          if (e.throwFired) {
            await v.panel.callout('THROW!', this.t ? 300 : 700);
            const origin = { x: DESIGN_W / 2, y: CC_Y - 40 };
            await Promise.all(e.thrown.map(async (i, k) => {
              await this.anim.wait(k * (this.t ? 40 : 160));
              const c = v.cc.cellCenter(i.cell);
              await v.particles.burst(origin, { x: GRID_X + c.x, y: CC_Y + c.y }, () => {}, { turbo: this.t, count: 8 });
              await v.cc.place([{ cell: i.cell, label: itemLabel(cfg, i) }], 0);
            }));
          }

          if (e.coinsCollected.length) {
            await v.cc.pulse(e.coinsCollected.map((c) => c.cell), this.t ? 200 : 450);
            ccTotal = this.addCollected(e.coinsCollected, ccTotal);
            const spins = e.coinsCollected.reduce((a, c) => a + c.spins, 0);
            if (spins) {
              v.panel.setSpins(before - 1 + spins);
              await v.panel.callout(`+${spins} SPIN${spins === 1 ? '' : 'S'}`, this.t ? 300 : 800);
            }
            await v.cc.collect(e.coinsCollected.map((c) => c.cell), this.t);
          }
          ccTotal = await this.gather(e.moves, ccTotal, e.meters);
          v.panel.setSpins(e.spinsLeft);
          if (ccTotal !== e.total) console.error(`Cash Collect showed ${ccTotal} but the engine has ${e.total}`);
          await this.anim.wait(this.t ? 120 : 400);
          break;
        }

        case 'ccEnd': {
          this.anim.skipping = false;
          await v.banner.countUp('CASH COLLECT WIN', e.total, this.t ? 400 : 1800);
          addWin(e.total);
          v.meters.show(e.meters);
          v.cc.visible = false;
          v.panel.visible = false;
          v.grid.visible = true;
          for (const p of v.pots) p.visible = true;
          v.message.set('');
          break;
        }

        case 'roundEnd':
          if (shown !== e.totalWin) console.error(`Presentation showed ${shown} but the round paid ${e.totalWin}`);
          v.hud.setWin(e.totalWin);
          if (e.totalWin >= cfg.bet * 20 && !this.t) await v.banner.countUp(bigWinTitle(e.totalWin / cfg.bet), e.totalWin, 2200);
          v.message.set(e.totalWin > 0 ? `WIN ${money(e.totalWin)}` : '');
          break;
      }
    }
  }

  /** Adds collected amounts to the running total; returns the new total. */
  private addCollected(collected: CcCollect[], total: number): number {
    for (const c of collected) for (const a of c.amounts) total += a;
    this.v.panel.setTotal(total);
    return total;
  }

  /** Animates the collector's moves: slide, collect the gems inside, grow at power-ups. */
  private async gather(moves: CcMove[], total: number, meters: number[]): Promise<number> {
    const { v } = this;
    for (const m of moves) {
      await v.cc.moveFrame(m.frame, this.t);
      await v.cc.collect(m.collected.map((c) => c.cell), this.t);
      total = this.addCollected(m.collected, total);
      v.panel.setGems(m.bar);
      await this.jackpots(m.collected, meters);
      if (m.grow) {
        await v.cc.growFrame(m.grow.frame, this.t);
        if (m.grow.spinsAdded) await v.panel.callout(`+${m.grow.spinsAdded} SPINS`, this.t ? 300 : 900);
      }
    }
    return total;
  }

  /** Shows a banner for each jackpot among the collected prizes. */
  private async jackpots(collected: CcCollect[], meters: number[]) {
    const { v, cfg } = this;
    for (const c of collected) {
      const item = this.items.get(c.id);
      if (!item) continue;
      for (let i = 0; i < item.prizes.length; i++) {
        const p = item.prizes[i];
        if (p.kind !== 'jackpot') continue;
        void v.meters.flash(p.jackpot);
        await v.banner.show(`${cfg.jackpots[p.jackpot].name.toUpperCase()} JACKPOT`, money(c.amounts[i]), this.t ? 400 : 1300);
      }
    }
    v.meters.show(meters);
  }

  /** Items of the round being presented, by id. */
  private readonly items = new Map<number, CcItem>();
}

function bigWinTitle(x: number): string {
  return x >= 100 ? 'MEGA WIN' : x >= 50 ? 'SUPER WIN' : 'BIG WIN';
}
