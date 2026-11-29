import { Application, Container } from 'pixi.js';
import raw from '../../math/cashcollect.config.json';
import {
  cashIn, cashOut, createState, CryptoRandom, loadConfig, playRound, MersenneTwister, settleRound,
  type RandomSource, type RawConfig, type RoundOptions, type RoundResult,
} from '../../src/engine/index.ts';
import { createSymbolArt } from './art/symbols.ts';
import { CC_Y, DESIGN_H, DESIGN_W, GEM_PALETTE, GRID_X, GRID_Y, money, POT_LABELS, POT_SCALE, POT_XS, POT_Y, setDenomination } from './art/theme.ts';
import { forcedFor, type Scenario } from './debug/force.ts';
import { DebugPanel } from './debug/panel.ts';
import { Presenter } from './game/Presenter.ts';
import { Anim } from './view/anim.ts';
import { Background, Banner, Hud, MessageBar, Meters, Title } from './view/chrome.ts';
import { CcPanel } from './view/CcPanel.ts';
import { CcView } from './view/CcView.ts';
import { GridView } from './view/GridView.ts';
import { prebakeLabels } from './view/coins.ts';
import { Particles } from './view/Particles.ts';
import { glowTexture, Pot } from './view/Pot.ts';

/** Credits added by Cash In, and loaded into the machine at start. */
const CASH_IN = 5_000;

const cfg = loadConfig(raw as RawConfig);
setDenomination(cfg.denomCents);
const state = createState(cfg, 0);
cashIn(state, CASH_IN);
let rng: RandomSource = new CryptoRandom();

const app = new Application();
await app.init({ background: '#120304', antialias: true, resolution: Math.min(window.devicePixelRatio, 2), autoDensity: true, resizeTo: window });
document.getElementById('stage')!.appendChild(app.canvas);

const root = new Container();
app.stage.addChild(root);
const fit = () => {
  const s = Math.min(app.screen.width / DESIGN_W, app.screen.height / DESIGN_H);
  root.scale.set(s);
  root.position.set((app.screen.width - DESIGN_W * s) / 2, (app.screen.height - DESIGN_H * s) / 2);
};
app.renderer.on('resize', fit);
fit();

const anim = new Anim(app.ticker);
const art = await createSymbolArt(app.renderer);

const background = new Background(anim);
const glow = glowTexture(app.renderer);
const pots = POT_LABELS.map((label, p) => new Pot(glow, anim, { x: POT_XS[p], y: POT_Y, scale: POT_SCALE, orbs: GEM_PALETTE[p], label }));
const particles = new Particles(glow, anim);
const grid = new GridView(cfg, art, anim);
grid.position.set(GRID_X, GRID_Y);
const cc = new CcView(cfg, art, anim);
cc.position.set(GRID_X, CC_Y);
const panel = new CcPanel(cfg, anim);
const meters = new Meters(cfg.jackpots.map((j) => j.name), anim);
const message = new MessageBar();
const banner = new Banner(anim);
const hud = new Hud(cfg.bet);
root.addChild(background, new Title(), meters, ...pots, panel, grid, cc, particles, message, hud, banner);

// Display-only starting position (not an outcome).
grid.snapTo(cfg.baseReels.map((s) => Math.floor(Math.random() * s.length)));
meters.show(state.meters);
hud.setBalance(state.credits);
message.set('PRESS SPIN TO PLAY');
art.prebake(prebakeLabels(cfg));

/** Set while Cash Collect is waiting for the player to press SPIN. */
let spinWaiter: (() => void) | null = null;
/** When the current SPIN prompt appeared (taps just after it are leftover skip taps, not a spin). */
let promptAt = 0;
const waitForSpin = (prompt: string) => new Promise<void>((resolve) => {
  anim.skipping = false; // a skip earlier in the round doesn't carry into the bonus spins
  promptAt = performance.now();
  message.set(prompt);
  hud.setSpinState('ready');
  spinWaiter = () => {
    spinWaiter = null;
    hud.setSpinState('busy');
    resolve();
  };
});
const presenter = new Presenter(cfg, { grid, cc, panel, meters, message, banner, hud, pots, particles }, anim, waitForSpin);

let forced: Scenario | null = null;
let busy = false;

const debug = new DebugPanel(cfg, {
  force: (s) => { forced = s; },
  setTurbo: (on) => { presenter.turbo = on; anim.speed = on ? 2.5 : 1; },
  useSeed: (seed) => { rng = seed === null ? new CryptoRandom() : new MersenneTwister(seed); },
  addCredits: (n) => { state.credits += n; if (!busy) hud.setBalance(state.credits); refreshSpin(); },
});

function refreshSpin() {
  hud.setSpinState(busy ? 'busy' : state.credits >= cfg.bet ? 'ready' : 'disabled');
  hud.setCashEnabled(!busy);
}
refreshSpin();

async function spin() {
  if (spinWaiter) {
    if (performance.now() - promptAt < 400) return; // ignore a double-tap that was meant as SKIP
    spinWaiter();
    return;
  }
  if (busy) { anim.skipping = true; return; }
  if (state.credits < cfg.bet) { message.set(state.credits === 0 ? 'PRESS CASH IN TO PLAY' : 'INSUFFICIENT CREDITS'); return; }

  const opts: RoundOptions = {};
  if (forced) {
    const f = forcedFor(cfg, forced);
    if (f.stops) opts.forceBaseStops = f.stops;
    else console.warn(`No stops found for scenario ${forced}`);
    if (f.pots) opts.forcePots = f.pots;
    forced = null;
    debug.clearPending();
  }

  const result = playRound(cfg, state, rng, opts);
  current = result;
  busy = true;
  refreshSpin();
  hud.setBalance(state.credits);
  try {
    await presenter.present(result);
  } finally {
    settleRound(state, result);
    anim.skipping = false;
    busy = false;
    hud.setBalance(state.credits);
    meters.show(state.meters);
    refreshSpin();
    debug.record(result);
  }
}

hud.spinButton.on('pointertap', () => void spin());
hud.cashInButton.on('pointertap', () => {
  if (busy) return;
  cashIn(state, CASH_IN);
  hud.setBalance(state.credits);
  hud.setWin(0);
  message.set(`CASHED IN ${money(CASH_IN)}`);
  refreshSpin();
});
hud.cashOutButton.on('pointertap', async () => {
  if (busy || state.credits === 0) return;
  const amount = cashOut(state);
  hud.setBalance(0);
  hud.setWin(0);
  refreshSpin();
  await banner.countUp('CASHED OUT', amount, 1200);
  message.set('PRESS CASH IN TO PLAY');
});
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); void spin(); }
});

// For debugging in the console.
let current: RoundResult | null = null;
Object.assign(window, { game: { cfg, state, waitingForSpin: () => spinWaiter !== null, currentRound: () => current } });
