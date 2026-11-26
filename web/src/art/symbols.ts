/**
 * Original placeholder art, drawn procedurally and baked into textures.
 *
 * Any symbol can be replaced by an image file listed in
 * web/public/assets/manifest.json, e.g.
 *   { "symbols": { "M1": "symbols/m1.png" }, "coin": "symbols/coin.png" }
 * Paths are relative to web/public/assets/. Missing entries fall back to the art here.
 */
import { Assets, Container, FillGradient, Graphics, Sprite, Text, Texture, type Renderer } from 'pixi.js';
import { C, CELL_H, CELL_W, FONT_CN, FONT_TITLE } from './theme.ts';

/** One prize as shown on a gem or coin: credits, a jackpot name, or spins. */
export type CoinLabel = { credits: number } | { jackpot: string } | { spins: number };

/**
 * A gem or coin as drawn: base game gems carry a colour (0 Green, 1 Blue,
 * 2 Red, 3 Tri); bonus gems have none (white diamond). Two prizes = a split double.
 */
export interface ItemLabel {
  kind: 'gem' | 'coin';
  color?: number;
  prizes: CoinLabel[];
}

export interface SymbolArt {
  /** Texture for a reel symbol by name (M1…F5, WW, CL). */
  symbol(name: string): Texture;
  /** Empty Cash Collect cell. */
  emptyCell: Texture;
  /** A gem or coin with its values baked in (cached). */
  item(label: ItemLabel): Texture;
  /** Pre-renders single items so spinning cells never render text. */
  prebake(labels: ItemLabel[]): void;
}

interface Manifest {
  symbols?: Record<string, string>;
  /** Plain coin face (the value is drawn on top). */
  coin?: string;
  /** Plain gem faces by colour name (Green, Blue, Red, Tri, Diamond); the value is drawn on top. */
  gems?: Record<string, string>;
  emptyCell?: string;
}

const W = CELL_W;
const H = CELL_H;

const vgrad = (stops: [number, number][]) =>
  new FillGradient({ type: 'linear', start: { x: 0, y: 0 }, end: { x: 0, y: 1 }, colorStops: stops.map(([offset, color]) => ({ offset, color })), textureSpace: 'local' });
const rgrad = (stops: [number, number][]) =>
  new FillGradient({
    type: 'radial', center: { x: 0.4, y: 0.35 }, innerRadius: 0, outerCenter: { x: 0.5, y: 0.5 }, outerRadius: 0.6,
    colorStops: stops.map(([offset, color]) => ({ offset, color })), textureSpace: 'local',
  });

const goldText = (text: string, size: number, family = FONT_TITLE, weight: '700' | '900' = '900') =>
  new Text({
    text,
    style: {
      fontFamily: family, fontSize: size, fontWeight: weight,
      fill: vgrad([[0, C.goldLight], [0.5, C.gold], [1, C.goldDark]]),
      stroke: { color: C.ink, width: Math.max(3, size / 12), join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.6, blur: 4, distance: 3, angle: Math.PI / 2 },
      padding: 12,
    },
  });

function center(t: Text, x = W / 2, y = H / 2) {
  t.anchor.set(0.5);
  t.position.set(x, y);
  return t;
}

/** Ornate tile with a Chinese character (high symbols). */
function charTile(ch: string, top: number, bottom: number): Container {
  const c = new Container();
  const pad = 8;
  const g = new Graphics()
    .roundRect(pad, pad, W - pad * 2, H - pad * 2, 16).fill(vgrad([[0, top], [1, bottom]]))
    .roundRect(pad, pad, W - pad * 2, H - pad * 2, 16).stroke({ width: 4, color: C.gold })
    .roundRect(pad + 7, pad + 7, W - (pad + 7) * 2, H - (pad + 7) * 2, 10).stroke({ width: 1.5, color: C.goldLight, alpha: 0.6 });
  // Corner knots
  for (const [x, y] of [[pad + 14, pad + 14], [W - pad - 14, pad + 14], [pad + 14, H - pad - 14], [W - pad - 14, H - pad - 14]]) {
    g.circle(x, y, 5).fill(C.gold).circle(x, y, 2).fill(bottom);
  }
  c.addChild(g, center(goldText(ch, 72, FONT_CN, '700'), W / 2, H / 2 + 2));
  return c;
}

/** Card-rank style low symbol. */
function rank(label: string, color: number): Container {
  const c = new Container();
  const g = new Graphics().ellipse(W / 2, H / 2 + 4, W * 0.34, H * 0.36).fill({ color, alpha: 0.18 });
  const t = new Text({
    text: label,
    style: {
      fontFamily: FONT_TITLE, fontSize: label.length > 1 ? 58 : 70, fontWeight: '900',
      fill: vgrad([[0, 0xffffff], [0.45, color], [1, darken(color, 0.45)]]),
      stroke: { color: C.ink, width: 6, join: 'round' },
      dropShadow: { color: 0x000000, alpha: 0.6, blur: 3, distance: 3, angle: Math.PI / 2 },
      padding: 12,
    },
  });
  c.addChild(g, center(t));
  return c;
}

function wild(): Container {
  const c = new Container();
  const g = new Graphics();
  // Golden burst
  const cx = W / 2, cy = H / 2, rays = 16;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const b = a + Math.PI / rays;
    g.moveTo(cx, cy).lineTo(cx + Math.cos(a) * 80, cy + Math.sin(a) * 62).lineTo(cx + Math.cos(b) * 80, cy + Math.sin(b) * 62).closePath();
  }
  g.fill({ color: C.gold, alpha: 0.35 });
  g.roundRect(14, 34, W - 28, H - 68, 14).fill(vgrad([[0, 0xe5333d], [1, C.redDark]])).roundRect(14, 34, W - 28, H - 68, 14).stroke({ width: 4, color: C.gold });
  c.addChild(g, center(goldText('WILD', 40), W / 2, H / 2 + 1));
  return c;
}

/** The collector: a jade medallion with 聚 ("gather"). Reel 1 only. */
function collector(): Container {
  const c = new Container();
  const cx = W / 2, cy = H / 2 - 6;
  const g = new Graphics()
    .circle(cx, cy, 46).fill({ color: 0x000000, alpha: 0.35 })
    .circle(cx, cy, 44).fill(rgrad([[0, 0x9effd6], [0.5, C.jade], [1, 0x07402e]]))
    .circle(cx, cy, 44).stroke({ width: 5, color: C.gold })
    .circle(cx, cy, 36).stroke({ width: 1.5, color: C.goldLight, alpha: 0.7 });
  const plate = new Graphics().roundRect(16, H - 30, W - 32, 24, 8).fill(vgrad([[0, 0xe5333d], [1, C.redDark]]))
    .roundRect(16, H - 30, W - 32, 24, 8).stroke({ width: 2, color: C.gold });
  const label = center(goldText('COLLECT', 17), W / 2, H - 18);
  c.addChild(g, center(goldText('聚', 50, FONT_CN, '700'), cx, cy + 2), plate, label);
  return c;
}

const GEM_COLORS: [number, number, number][] = [
  [0xb9ffd8, 0x2fd17a, 0x0a5a30], // Green
  [0xcfe6ff, 0x3f8cff, 0x0f2f7a], // Blue
  [0xffd0d0, 0xff3f4a, 0x7a0a12], // Red
];
const DIAMOND: [number, number, number] = [0xffffff, 0xa8ecff, 0x2a7f9e];

/** A faceted gem. Colour 0–2, 3 = tri-colour, undefined = white bonus diamond. */
function gem(color?: number): Container {
  const c = new Container();
  const cx = W / 2, top = 14, girdle = 42, bottom = H - 10, half = 54, table = 26;
  const outline = [cx - table, top, cx + table, top, cx + half, girdle, cx, bottom, cx - half, girdle];
  const g = new Graphics();
  g.poly(outline).fill({ color: 0x000000, alpha: 0.35 });
  const fill = (cols: [number, number, number]) => vgrad([[0, cols[0]], [0.45, cols[1]], [1, cols[2]]]);
  if (color === 3) {
    // Tri: three vertical bands of the pot colours.
    const bands = [[cx - half, cx - half / 3], [cx - half / 3, cx + half / 3], [cx + half / 3, cx + half]];
    bands.forEach(([x0, x1], i) => {
      const m = new Graphics().rect(x0, 0, x1 - x0, H).fill(0xffffff);
      const band = new Graphics().poly(outline).fill(fill(GEM_COLORS[i]));
      band.mask = m;
      c.addChild(m, band);
    });
  } else {
    g.poly(outline).fill(fill(color === undefined ? DIAMOND : GEM_COLORS[color]));
  }
  const facets = new Graphics()
    .moveTo(cx - half, girdle).lineTo(cx + half, girdle)
    .moveTo(cx - table, top).lineTo(cx - table / 2, girdle).lineTo(cx, bottom)
    .moveTo(cx + table, top).lineTo(cx + table / 2, girdle).lineTo(cx, bottom)
    .moveTo(cx - table / 2, girdle).lineTo(cx, top).lineTo(cx + table / 2, girdle)
    .stroke({ width: 1.5, color: 0xffffff, alpha: 0.45 })
    .poly(outline).stroke({ width: 3, color: color === undefined ? 0xe8fbff : C.goldLight, alpha: 0.95 });
  c.addChildAt(g, 0);
  c.addChild(facets);
  return c;
}

/** Jade coin for a spin coin (More Spins). */
function spinCoin(): Container {
  const c = new Container();
  const r = 50;
  c.addChild(new Graphics()
    .circle(W / 2, H / 2, r + 2).fill({ color: 0x000000, alpha: 0.35 })
    .circle(W / 2, H / 2, r).fill(rgrad([[0, 0xb6ffe0], [0.55, C.jade], [1, 0x07402e]]))
    .circle(W / 2, H / 2, r).stroke({ width: 3, color: C.gold })
    .circle(W / 2, H / 2, r - 7).stroke({ width: 2, color: C.goldLight, alpha: 0.7 }));
  return c;
}

function valueCoin(): Container {
  // Solid gold face (no hole) so the value reads clearly.
  const c = new Container();
  const r = 50;
  c.addChild(new Graphics()
    .circle(W / 2, H / 2, r + 2).fill({ color: 0x000000, alpha: 0.35 })
    .circle(W / 2, H / 2, r).fill(rgrad([[0, C.goldLight], [0.55, C.gold], [1, C.goldDark]]))
    .circle(W / 2, H / 2, r).stroke({ width: 3, color: 0x6b4510 })
    .circle(W / 2, H / 2, r - 7).stroke({ width: 2, color: 0x8a5a14, alpha: 0.8 })
    .circle(W / 2, H / 2, r - 12).fill({ color: C.redDark, alpha: 0.85 }));
  return c;
}

function emptyCell(): Container {
  const c = new Container();
  c.addChild(new Graphics()
    .roundRect(6, 6, W - 12, H - 12, 12).fill({ color: 0x000000, alpha: 0.35 })
    .roundRect(6, 6, W - 12, H - 12, 12).stroke({ width: 1.5, color: C.goldDark, alpha: 0.6 }));
  return c;
}

function darken(color: number, f: number): number {
  const r = ((color >> 16) & 255) * (1 - f), g = ((color >> 8) & 255) * (1 - f), b = (color & 255) * (1 - f);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

const PROCEDURAL: Record<string, () => Container> = {
  M1: () => charTile('福', 0xd62a2a, 0x6e0c12),
  M2: () => charTile('禄', 0x1d9b72, 0x0a4a36),
  M3: () => charTile('寿', 0x7d3bc0, 0x35145e),
  M4: () => charTile('喜', 0xe0781e, 0x7a3408),
  F1: () => rank('A', 0xff4d4d),
  F2: () => rank('K', 0x3fd0a0),
  F3: () => rank('Q', 0x5aa8ff),
  F4: () => rank('J', 0xc77dff),
  F5: () => rank('10', 0xffb347),
  WW: wild,
  CL: collector,
  MB: () => gem(0),
};

export async function createSymbolArt(renderer: Renderer): Promise<SymbolArt> {
  await document.fonts.ready;
  await Promise.all([document.fonts.load(`40px ${FONT_CN}`, '福禄寿喜聚'), document.fonts.load(`900 40px ${FONT_TITLE}`)]).catch(() => {});

  let manifest: Manifest = {};
  try {
    const res = await fetch('assets/manifest.json');
    if (res.ok) manifest = (await res.json()) as Manifest;
  } catch { /* no manifest: all procedural */ }

  const bake = (c: Container) => renderer.generateTexture({ target: c, resolution: 2, frame: undefined, antialias: true });
  const load = async (path: string | undefined, fallback: () => Container): Promise<Texture> => {
    if (path) {
      try { return await Assets.load<Texture>(`assets/${path}`); } catch (e) { console.warn(`Asset ${path} failed to load; using placeholder`, e); }
    }
    return bakeFixed(bake, fallback());
  };

  const symbols: Record<string, Texture> = {};
  for (const [name, make] of Object.entries(PROCEDURAL)) symbols[name] = await load(manifest.symbols?.[name], make);
  const coinTex = await load(manifest.coin, valueCoin);
  const spinTex = await load(undefined, spinCoin);
  const gemNames = ['Green', 'Blue', 'Red', 'Tri', 'Diamond'];
  const gemTex = await Promise.all(gemNames.map((n, i) => load(manifest.gems?.[n], () => gem(i < 4 ? i : undefined))));
  const empty = await load(manifest.emptyCell, emptyCell);
  const cache = new Map<string, Texture>();

  return {
    symbol: (name) => symbols[name] ?? Texture.WHITE,
    emptyCell: empty,
    item,
    prebake: (labels) => labels.forEach(item),
  };

  function face(label: ItemLabel, p: CoinLabel): Texture {
    if (label.kind === 'gem') return gemTex[label.color ?? 4];
    return 'spins' in p ? spinTex : coinTex;
  }

  function valueText(p: CoinLabel): Text {
    const text = 'credits' in p ? p.credits.toLocaleString('en-US') : 'jackpot' in p ? p.jackpot.toUpperCase() : `+${p.spins}`;
    const size = 'spins' in p ? 40 : 'jackpot' in p ? (p.jackpot.length > 4 ? 19 : 22) : p.credits >= 1000 ? 24 : 28;
    const t = 'jackpot' in p ? goldText(text, size) : new Text({
      text, style: { fontFamily: FONT_TITLE, fontSize: size, fontWeight: '900', fill: C.cream, stroke: { color: C.ink, width: 5, join: 'round' }, padding: 8 },
    });
    t.anchor.set(0.5);
    return t;
  }

  /** One prize on its face, cell-sized. */
  function single(label: ItemLabel, p: CoinLabel): Container {
    const c = new Container();
    const t = valueText(p);
    t.position.set(W / 2, label.kind === 'gem' ? H / 2 - 4 : H / 2 + 2);
    c.addChild(new Sprite(face(label, p)), t);
    if ('spins' in p) {
      const sub = new Text({ text: 'SPINS', style: { fontFamily: FONT_TITLE, fontSize: 13, fontWeight: '900', fill: C.goldLight, stroke: { color: C.ink, width: 3 }, padding: 4 } });
      sub.anchor.set(0.5);
      sub.position.set(W / 2, H / 2 + 28);
      c.addChild(sub);
    }
    return c;
  }

  function item(label: ItemLabel): Texture {
    const key = JSON.stringify(label);
    let tex = cache.get(key);
    if (tex) return tex;
    const c = new Container();
    if (label.prizes.length === 1) {
      c.addChild(single(label, label.prizes[0]));
    } else {
      // A split double: two smaller items side by side.
      label.prizes.forEach((p, i) => {
        const s = single(label, p);
        s.scale.set(0.62);
        s.position.set(i === 0 ? -6 : W * 0.38 + 6, H * 0.19);
        c.addChild(s);
      });
      const x2 = new Text({ text: '×2', style: { fontFamily: FONT_TITLE, fontSize: 18, fontWeight: '900', fill: C.goldLight, stroke: { color: C.ink, width: 4 }, padding: 4 } });
      x2.anchor.set(0.5, 0);
      x2.position.set(W / 2, 2);
      c.addChild(x2);
    }
    tex = bakeFixed(bake, c);
    cache.set(key, tex);
    return tex;
  }
}

/** Bakes a cell-sized texture regardless of the content's own bounds (keeps every symbol aligned). */
function bakeFixed(bake: (c: Container) => Texture, content: Container): Texture {
  const frame = new Container();
  frame.addChild(new Graphics().rect(0, 0, W, H).fill({ color: 0x000000, alpha: 0.001 }), content);
  const mask = new Graphics().rect(0, 0, W, H).fill(0xffffff);
  frame.addChild(mask);
  content.mask = mask;
  return bake(frame);
}
