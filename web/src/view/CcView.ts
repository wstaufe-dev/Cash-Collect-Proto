/**
 * Cash Collect board: a 5 × 5 grid whose bottom three rows sit over the reels.
 *
 * Each cell is a one-row reel over the strip for the collector's current
 * size, and stops on the stop the engine chose. Trigger gems and thrown gems
 * are placed on top of their cells. The collector is a glowing frame that
 * slides to each gem and grows at power-ups, exactly as the engine's moves say.
 */
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { CC_BLANK, type Frame, type GameConfig } from '../../../src/engine/index.ts';
import type { ItemLabel, SymbolArt } from '../art/symbols.ts';
import { C, CC_N, CELL_H, CELL_W } from '../art/theme.ts';
import { easeInOutSine, easeOutBack, easeOutCubic, linear, type Anim } from './anim.ts';
import { cosmeticItem } from './coins.ts';
import { ReelView, type ReelArt } from './ReelView.ts';

/** Alpha for a coin outside the collector: lost, but still visible. */
export const LOST_ALPHA = 0.3;

class Cell extends Container {
  readonly reel: ReelView;
  /** A gem placed on the cell (trigger or thrown), shown over the reel. */
  readonly placed = new Sprite();

  constructor(art: SymbolArt, reelArt: ReelArt, strip: number[], anim: Anim) {
    super();
    const bg = new Sprite(art.emptyCell);
    this.reel = new ReelView(strip, reelArt, anim, { rows: 1 });
    const mask = new Graphics().rect(0, 0, CELL_W, CELL_H).fill(0xffffff);
    this.reel.mask = mask;
    this.placed.anchor.set(0.5);
    this.placed.position.set(CELL_W / 2, CELL_H / 2);
    this.placed.visible = false;
    this.addChild(bg, mask, this.reel, this.placed);
  }

  /** What is showing on this cell (the placed gem, else the reel's landed symbol). */
  get content(): Container {
    return this.placed.visible ? this.placed : this.reel.spriteAt(0);
  }
}

export class CcView extends Container {
  private readonly cells: Cell[] = [];
  private readonly back = new Graphics();
  private readonly frameG = new Graphics();
  private readonly badge: Sprite;
  private f = { x: 0, y: 0, size: 2 };
  private stripSize = 0;

  constructor(private readonly cfg: GameConfig, private readonly art: SymbolArt, private readonly anim: Anim) {
    super();
    const W = CELL_W * CC_N, H = CELL_H * CC_N;
    this.back.roundRect(-14, -14, W + 28, H + 28, 18).fill(C.goldDark)
      .roundRect(-10, -10, W + 20, H + 20, 16).fill(C.cellBg)
      .roundRect(-14, -14, W + 28, H + 28, 18).stroke({ width: 3, color: C.gold });
    this.addChild(this.back);
    const reelArt: ReelArt = {
      symbol: (s) => (s === CC_BLANK ? Texture.EMPTY : Texture.WHITE),
      isMoney: (s) => s !== CC_BLANK,
      coin: (l) => art.item(l),
      randomLabel: (s) => cosmeticItem(cfg, s),
    };
    const first = cfg.ccStrips[cfg.ccStartSize];
    for (let c = 0; c < CC_N * CC_N; c++) {
      const cell = new Cell(art, reelArt, first, anim);
      cell.position.set(Math.floor(c / CC_N) * CELL_W, (c % CC_N) * CELL_H);
      this.cells.push(cell);
      this.addChild(cell);
    }
    this.badge = new Sprite(art.symbol('CL'));
    this.badge.anchor.set(0.5);
    this.badge.scale.set(0.5);
    this.addChild(this.frameG, this.badge);
    this.visible = false;
  }

  /** Centre of a cell in this view's coordinates. */
  cellCenter(cell: number) {
    return { x: Math.floor(cell / CC_N) * CELL_W + CELL_W / 2, y: (cell % CC_N) * CELL_H + CELL_H / 2 };
  }

  /** Clears the board: every cell shows a blank stop of the starting strip. */
  reset(frame: Frame) {
    this.stripSize = 0;
    this.useStrip(this.cfg.ccStartSize);
    for (const c of this.cells) {
      c.placed.visible = false;
      c.placed.scale.set(1);
      c.alpha = 1;
      c.reel.alpha = 1;
    }
    this.setFrame(frame);
  }

  /** Switches every cell to the strip for `size`, resting on a blank stop (display only). */
  private useStrip(size: number) {
    if (size === this.stripSize) return;
    this.stripSize = size;
    const strip = this.cfg.ccStrips[size];
    const blanks = strip.flatMap((s, i) => (s === CC_BLANK ? [i] : []));
    for (const c of this.cells) c.reel.setStrip(strip, blanks[Math.floor(Math.random() * blanks.length)] ?? 0);
  }

  setFrame(f: Frame) {
    this.f = { ...f };
    this.drawFrame();
  }

  private drawFrame() {
    const { x, y, size } = this.f;
    const px = x * CELL_W, py = y * CELL_H, w = size * CELL_W, h = size * CELL_H;
    this.frameG.clear()
      .roundRect(px - 2, py - 2, w + 4, h + 4, 14).fill({ color: C.gold, alpha: 0.08 })
      .roundRect(px + 2, py + 2, w - 4, h - 4, 12).stroke({ width: 10, color: C.gold, alpha: 0.35 })
      .roundRect(px + 2, py + 2, w - 4, h - 4, 12).stroke({ width: 4, color: C.goldLight });
    this.badge.position.set(px + 30, py + 26);
  }

  /** Slides the frame to `to` (same size). */
  async moveFrame(to: Frame, turbo: boolean) {
    const from = { ...this.f };
    const dist = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    if (dist === 0) return;
    await this.anim.tween((turbo ? 90 : 230) + dist * (turbo ? 40 : 110), (t) => {
      this.f = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, size: from.size };
      this.drawFrame();
    }, easeInOutSine);
    this.setFrame(to);
  }

  /** Grows the frame to `to`. */
  async growFrame(to: Frame, turbo: boolean) {
    const from = { ...this.f };
    await this.anim.tween(turbo ? 220 : 650, (t) => {
      this.f = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, size: from.size + (to.size - from.size) * t };
      this.drawFrame();
    }, easeOutBack);
    this.setFrame(to);
  }

  /** Places gems on cells (trigger gems, thrown gems) with a pop. */
  async place(items: { cell: number; label: ItemLabel }[], stagger: number) {
    await Promise.all(items.map(async ({ cell, label }, i) => {
      await this.anim.wait(i * stagger);
      const c = this.cells[cell];
      c.placed.texture = this.art.item(label);
      c.placed.visible = true;
      c.reel.alpha = 0;
      await this.anim.tween(320, (t) => c.placed.scale.set(0.3 + 0.7 * t), easeOutBack);
    }));
  }

  /**
   * Spins every cell on the strip for `size` and stops each on the engine's
   * stop, showing `labels` where something landed. `lost` cells dim as they stop.
   */
  async spin(size: number, stops: number[], labels: Map<number, ItemLabel>, lost: Set<number>, turbo: boolean) {
    for (const c of this.cells) {
      c.placed.visible = false;
      c.placed.scale.set(1);
      c.alpha = 1;
      c.reel.alpha = 1;
    }
    this.useStrip(size);
    await Promise.all(this.cells.map((c, cell) => {
      const col = Math.floor(cell / CC_N);
      const row = cell % CC_N;
      return c.reel.spinTo(stops[cell], [labels.get(cell) ?? null], (turbo ? 15 : 55) * col + (turbo ? 0 : row * 12), turbo ? 4 : 7 + col * 2)
        .then(() => { if (lost.has(cell)) c.alpha = LOST_ALPHA; });
    }));
  }

  /** Collect cells: each pops, then fades out. */
  async collect(cells: number[], turbo: boolean) {
    await Promise.all(cells.map(async (cell) => {
      const c = this.cells[cell];
      const s = c.content;
      await this.anim.tween(turbo ? 120 : 260, (t) => s.scale.set(1 + 0.3 * Math.sin(t * Math.PI)), linear);
      await this.anim.tween(turbo ? 80 : 200, (t) => { c.alpha = 1 - 0.85 * t; }, easeOutCubic);
    }));
  }

  /** Brief highlight on cells (e.g. coins counted inside the frame). */
  async pulse(cells: number[], ms: number) {
    const sprites = cells.map((c) => this.cells[c].content);
    await this.anim.tween(ms, (t) => {
      const k = 1 + 0.15 * Math.sin(t * Math.PI * 2) ** 2;
      for (const s of sprites) s.scale.set(k);
    }, easeInOutSine);
    for (const s of sprites) s.scale.set(1);
  }
}
