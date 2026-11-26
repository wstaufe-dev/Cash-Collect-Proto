/** Turning engine prizes into item labels, and cosmetic draws for things that only spin past. */
import { CC_GEM, type CcItem, type GameConfig, type GemLanding, type Prize, type WeightedTable } from '../../../src/engine/index.ts';
import type { CoinLabel, ItemLabel } from '../art/symbols.ts';

export function prizeLabel(cfg: GameConfig, p: Prize): CoinLabel {
  if (p.kind === 'credits') return { credits: p.credits };
  if (p.kind === 'jackpot') return { jackpot: cfg.jackpots[p.jackpot].name };
  return { spins: p.spins };
}

/** A base game gem as it landed. */
export function gemLabel(cfg: GameConfig, g: GemLanding): ItemLabel {
  return { kind: 'gem', color: g.color, prizes: [prizeLabel(cfg, g.prize)] };
}

/** A Cash Collect gem or coin as the engine made it. */
export function itemLabel(cfg: GameConfig, i: CcItem): ItemLabel {
  return { kind: i.kind, color: i.color, prizes: i.prizes.map((p) => prizeLabel(cfg, p)) };
}

const cosmetic = <T>(t: WeightedTable<T>): T => t.items[t.indexFor(Math.floor(Math.random() * t.total))];

/** A gem only spinning past on the base reels. Display only, never an outcome. */
export function cosmeticGem(cfg: GameConfig): ItemLabel {
  return { kind: 'gem', color: cosmetic(cfg.gemColor), prizes: [prizeLabel(cfg, cosmetic(cfg.mbBase))] };
}

/** A gem or coin only spinning past on a Cash Collect cell. Display only, never an outcome. */
export function cosmeticItem(cfg: GameConfig, sym: number): ItemLabel {
  return sym === CC_GEM
    ? { kind: 'gem', prizes: [prizeLabel(cfg, cosmetic(cfg.mbBonus))] }
    : { kind: 'coin', prizes: [prizeLabel(cfg, cosmetic(cfg.coinPay))] };
}

/** Single items worth pre-rendering. */
export function prebakeLabels(cfg: GameConfig): ItemLabel[] {
  const out: ItemLabel[] = [];
  for (let color = 0; color < 4; color++) for (const p of cfg.mbBase.items) out.push({ kind: 'gem', color, prizes: [prizeLabel(cfg, p)] });
  for (const p of cfg.mbBonus.items) out.push({ kind: 'gem', prizes: [prizeLabel(cfg, p)] });
  for (const p of [...cfg.coinPay.items, ...cfg.spinCoinAward.items]) out.push({ kind: 'coin', prizes: [prizeLabel(cfg, p)] });
  return out;
}
