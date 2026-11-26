/** Panel above the Cash Collect grid: active modifiers, power-up bar, spins left and total. */
import { Container, Graphics, Text } from 'pixi.js';
import type { GameConfig } from '../../../src/engine/index.ts';
import { C, CC_PANEL_Y, DESIGN_W, FONT_TITLE, GEM_PALETTE, money, POT_LABELS } from '../art/theme.ts';
import { linear, type Anim } from './anim.ts';

const BAR_X = 60;
const BAR_W = DESIGN_W - 120;

const label = (size: number, color: number = C.cream) => new Text({
  text: '', style: { fontFamily: FONT_TITLE, fontSize: size, fontWeight: '900', fill: color, stroke: { color: C.ink, width: Math.max(3, size / 7), join: 'round' }, padding: 8 },
});

export class CcPanel extends Container {
  private readonly badges: Container[] = [];
  private readonly bar = new Graphics();
  private readonly barText = label(20, C.goldLight);
  private readonly spins = label(34);
  private readonly total = label(34, C.goldLight);
  private readonly pop = label(40, C.goldLight);
  private gems = 0;

  constructor(private readonly cfg: GameConfig, private readonly anim: Anim) {
    super();
    this.position.set(0, CC_PANEL_Y);
    POT_LABELS.forEach((name, p) => {
      const b = new Container();
      const w = 196;
      b.addChild(new Graphics().roundRect(-w / 2, 0, w, 40, 12).fill(GEM_PALETTE[p][2]).roundRect(-w / 2, 0, w, 40, 12).stroke({ width: 3, color: GEM_PALETTE[p][1] }));
      const t = label(20);
      t.text = name;
      t.anchor.set(0.5);
      t.position.set(0, 20);
      b.addChild(t);
      b.position.set(DESIGN_W / 2 + (p - 1) * 216, 0);
      this.badges.push(b);
      this.addChild(b);
    });
    this.barText.anchor.set(0.5, 0);
    this.barText.position.set(DESIGN_W / 2, 58);
    this.spins.anchor.set(0, 0.5);
    this.spins.position.set(BAR_X, 196);
    this.total.anchor.set(1, 0.5);
    this.total.position.set(BAR_X + BAR_W, 196);
    this.pop.anchor.set(0.5);
    this.pop.position.set(DESIGN_W / 2, 196);
    this.pop.visible = false;
    this.addChild(this.bar, this.barText, this.spins, this.total, this.pop);
    this.visible = false;
  }

  start(pots: boolean[]) {
    this.badges.forEach((b, p) => { b.alpha = pots[p] ? 1 : 0.22; });
    this.setGems(0);
    this.setTotal(0);
  }

  setSpins(n: number) {
    this.spins.text = `SPINS ${n}`;
  }

  setTotal(credits: number) {
    this.total.text = money(credits);
  }

  /** Power-up bar: gems collected so far against the next threshold. */
  setGems(n: number) {
    this.gems = n;
    const ups = this.cfg.powerUps;
    const max = ups[ups.length - 1].gems;
    const next = ups.find((u) => u.gems > n);
    const g = this.bar.clear();
    const y = 92, h = 34;
    g.roundRect(BAR_X - 4, y - 4, BAR_W + 8, h + 8, 14).fill(C.goldDark)
      .roundRect(BAR_X, y, BAR_W, h, 11).fill(0x1a0505);
    const fill = Math.min(1, n / max) * BAR_W;
    if (fill > 0) g.roundRect(BAR_X, y, Math.max(fill, 22), h, 11).fill(C.gold);
    for (const u of ups) {
      const x = BAR_X + (u.gems / max) * BAR_W;
      g.moveTo(x, y - 6).lineTo(x, y + h + 6).stroke({ width: 3, color: n >= u.gems ? C.goldLight : C.cream, alpha: 0.9 });
    }
    this.barText.text = next ? `GEMS ${n} / ${next.gems} → ${next.size}×${next.size} +${next.spins} SPINS` : `GEMS ${n} · FULL GRID`;
  }

  get gemCount() {
    return this.gems;
  }

  /** A short call-out in the middle of the panel (e.g. "+3 SPINS"). */
  async callout(text: string, ms: number) {
    this.pop.text = text;
    this.pop.visible = true;
    await this.anim.tween(ms, (t) => {
      this.pop.scale.set(0.6 + 0.6 * Math.min(1, t * 4));
      this.pop.alpha = t < 0.75 ? 1 : 1 - (t - 0.75) * 4;
    }, linear);
    this.pop.visible = false;
  }
}
