/** The 5 × 3 reel window: reels, win highlights, anticipation glow. */
import { Container, Graphics } from 'pixi.js';
import type { GameConfig, GemLanding, LineWin } from '../../../src/engine/index.ts';
import type { SymbolArt } from '../art/symbols.ts';
import { C, CELL_H, CELL_W, GRID_H, GRID_W, REELS, ROWS } from '../art/theme.ts';
import { easeInOutSine, type Anim } from './anim.ts';
import { cosmeticGem, gemLabel } from './coins.ts';
import { ReelView, type ItemLabel, type ReelArt } from './ReelView.ts';

export class GridView extends Container {
  readonly reels: ReelView[] = [];
  private readonly back = new Graphics();
  private readonly glow = new Graphics();
  private readonly lineLayer = new Graphics();
  private stops: number[];

  constructor(private readonly cfg: GameConfig, private readonly art: SymbolArt, private readonly anim: Anim) {
    super();
    this.stops = cfg.baseReels.map(() => 0);
    this.drawBack();
    this.addChild(this.back, this.glow);
    const reelArt: ReelArt = {
      symbol: (s) => art.symbol(cfg.symbols[s]),
      isMoney: (s) => s === cfg.gem,
      coin: (l) => art.item(l),
      randomLabel: () => cosmeticGem(cfg),
    };
    for (let r = 0; r < REELS; r++) {
      const reel = new ReelView(cfg.baseReels[r], reelArt, anim);
      reel.x = r * CELL_W;
      const mask = new Graphics().rect(r * CELL_W, 0, CELL_W, GRID_H).fill(0xffffff);
      reel.mask = mask;
      this.addChild(mask, reel);
      this.reels.push(reel);
    }
    this.addChild(this.lineLayer);
  }

  drawBack() {
    const g = this.back.clear();
    g.roundRect(-14, -14, GRID_W + 28, GRID_H + 28, 18).fill(C.goldDark)
      .roundRect(-10, -10, GRID_W + 20, GRID_H + 20, 16).fill(C.cellBg)
      .roundRect(-14, -14, GRID_W + 28, GRID_H + 28, 18).stroke({ width: 3, color: C.gold });
    for (let r = 1; r < REELS; r++) g.moveTo(r * CELL_W, 0).lineTo(r * CELL_W, GRID_H).stroke({ width: 1, color: C.goldDark, alpha: 0.5 });
  }

  /** Gem labels for each reel's three visible rows (null where there is no gem). */
  private landedLabels(gems: GemLanding[]): (ItemLabel | null)[][] {
    const out = this.reels.map(() => new Array<ItemLabel | null>(ROWS).fill(null));
    for (const g of gems) out[Math.floor(g.cell / ROWS)][g.cell % ROWS] = gemLabel(this.cfg, g);
    return out;
  }

  spriteAt(cell: number): Container {
    return this.reels[Math.floor(cell / ROWS)].spriteAt(cell % ROWS);
  }

  /** Spin all reels to `stops`. When the collector lands on reel 1, the other reels glow while they finish. */
  async spin(stops: number[], gems: GemLanding[], collector: boolean, turbo: boolean, onReelStop?: (reel: number) => void) {
    this.clearWins();
    const labels = this.landedLabels(gems);
    let extra = 0;
    const spins = this.reels.map((reel, r) => {
      const anticipate = !turbo && collector && r > 0 && !gems.some((g) => Math.floor(g.cell / ROWS) < r);
      if (anticipate) extra += 14;
      const distance = (turbo ? 6 : 12) + r * (turbo ? 2 : 5) + extra;
      return reel.spinTo(stops[r], labels[r], r * (turbo ? 20 : 70), distance, anticipate ? () => this.showGlow(r) : undefined)
        .then(() => onReelStop?.(r));
    });
    await Promise.all(spins);
    this.glow.clear();
    this.stops = stops.slice();
  }

  snapTo(stops: number[], gems?: GemLanding[]) {
    const labels = gems ? this.landedLabels(gems) : null;
    this.reels.forEach((reel, r) => reel.snap(stops[r], labels?.[r]));
    this.stops = stops.slice();
    this.glow.clear();
  }

  private showGlow(reel: number) {
    this.glow.clear().roundRect(reel * CELL_W + 2, -6, CELL_W - 4, GRID_H + 12, 12).fill({ color: C.gold, alpha: 0.18 })
      .roundRect(reel * CELL_W + 2, -6, CELL_W - 4, GRID_H + 12, 12).stroke({ width: 4, color: C.goldLight, alpha: 0.9 });
  }

  /** Draws the winning lines and pulses their symbols. */
  async showLineWins(wins: LineWin[], ms: number) {
    const g = this.lineLayer.clear();
    const cells = new Set<number>();
    for (const w of wins) {
      const rows = this.cfg.lines[w.line];
      const pts = rows.map((row, r) => [r * CELL_W + CELL_W / 2, row * CELL_H + CELL_H / 2] as const);
      g.moveTo(pts[0][0] - CELL_W / 2, pts[0][1]);
      for (const [x, y] of pts) g.lineTo(x, y);
      g.lineTo(pts[4][0] + CELL_W / 2, pts[4][1]);
      g.stroke({ width: 5, color: lineColor(w.line), alpha: 0.9, join: 'round', cap: 'round' });
      for (let r = 0; r < w.count; r++) cells.add(r * ROWS + rows[r]);
    }
    await this.pulse([...cells], ms);
  }

  /** Shows each winning line on its own, one after another. */
  async cycleLines(wins: LineWin[], perLineMs: number) {
    for (const w of wins) await this.showLineWins([w], perLineMs);
    this.clearWins();
  }

  async pulse(cells: number[], ms: number) {
    const sprites = cells.map((c) => this.spriteAt(c));
    await this.anim.tween(ms, (t) => {
      const s = 1 + 0.12 * Math.sin(t * Math.PI * 3) ** 2;
      for (const sp of sprites) sp.scale.set(s);
    }, easeInOutSine);
    for (const sp of sprites) sp.scale.set(1);
  }

  clearWins() {
    this.lineLayer.clear();
  }

  /** Dims every cell except `keep`. */
  dimExcept(keep: Set<number>, alpha: number) {
    for (let c = 0; c < REELS * ROWS; c++) this.spriteAt(c).alpha = keep.has(c) ? 1 : alpha;
  }
}

const LINE_COLORS = [0xffe066, 0xff6b6b, 0x6bffb0, 0x6bc5ff, 0xd27bff, 0xffa94d, 0xffffff];
const lineColor = (i: number) => LINE_COLORS[i % LINE_COLORS.length];
