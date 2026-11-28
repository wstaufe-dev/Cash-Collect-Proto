/**
 * Random numbers.
 *
 * A RandomSource supplies only raw uint32 values. Turning those into
 * choices (randInt, weighted picks) is done here, so every consumer maps
 * random values to outcomes the same way.
 */

export interface RandomSource {
  /** A uniformly distributed integer in [0, 2^32). */
  nextUint32(): number;
}

const TWO_32 = 0x1_0000_0000;

/** Uniform integer in [0, bound), without modulo bias (rejection sampling). */
export function randInt(src: RandomSource, bound: number): number {
  if (!Number.isInteger(bound) || bound <= 0 || bound > TWO_32) throw new RangeError(`randInt: bad bound ${bound}`);
  const limit = TWO_32 - (TWO_32 % bound);
  for (;;) {
    const x = src.nextUint32();
    if (x < limit) return x % bound;
  }
}

/** Items with integer weights; pick() draws one with probability weight / total. */
export class WeightedTable<T> {
  readonly items: readonly T[];
  readonly weights: readonly number[];
  readonly total: number;
  private readonly cumulative: Float64Array;

  constructor(items: T[], weights: number[]) {
    if (items.length !== weights.length || items.length === 0) throw new Error('WeightedTable: items and weights must be non-empty and the same length');
    this.items = items;
    this.weights = weights;
    this.cumulative = new Float64Array(weights.length);
    let t = 0;
    weights.forEach((w, i) => {
      if (!Number.isInteger(w) || w <= 0) throw new Error(`WeightedTable: weight ${w} at ${i} must be a positive integer`);
      t += w;
      this.cumulative[i] = t;
    });
    this.total = t;
  }

  /** Index of the item a raw draw r in [0, total) selects. */
  indexFor(r: number): number {
    const c = this.cumulative;
    let lo = 0;
    let hi = c.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (r < c[mid]) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  pickIndex(src: RandomSource): number {
    return this.indexFor(randInt(src, this.total));
  }

  pick(src: RandomSource): T {
    return this.items[this.pickIndex(src)];
  }

  probability(i: number): number {
    return this.weights[i] / this.total;
  }
}

const MT_N = 624;
const MT_M = 397;

/**
 * MT19937 Mersenne Twister (Matsumoto & Nishimura, 1997): the standard
 * 32-bit generator, period 2^19937 − 1. Statistically strong, not
 * cryptographic. Used by the simulator and for seeded game sessions.
 *
 * `new MersenneTwister(seed, stream)` seeds with init_by_array([seed, stream]),
 * so each (seed, stream) pair gives its own sequence; the simulator gives
 * every worker its own stream. The reference seedings are also available
 * (`withGenrand`, `withKey`) and are checked against the published test values.
 */
export class MersenneTwister implements RandomSource {
  private readonly mt = new Uint32Array(MT_N);
  private mti = MT_N;

  constructor(seed: number, stream = 0) {
    this.initByArray([seed >>> 0, stream >>> 0]);
  }

  /** Reference seeding init_genrand(seed). */
  static withGenrand(seed: number): MersenneTwister {
    const m = new MersenneTwister(0);
    m.initGenrand(seed);
    return m;
  }

  /** Reference seeding init_by_array(key). */
  static withKey(key: number[]): MersenneTwister {
    const m = new MersenneTwister(0);
    m.initByArray(key);
    return m;
  }

  private initGenrand(seed: number) {
    const mt = this.mt;
    mt[0] = seed >>> 0;
    for (let i = 1; i < MT_N; i++) {
      const prev = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = (Math.imul(1812433253, prev) + i) >>> 0;
    }
    this.mti = MT_N;
  }

  private initByArray(key: number[]) {
    if (key.length === 0) throw new RangeError('MersenneTwister: key must not be empty');
    const mt = this.mt;
    this.initGenrand(19650218);
    let i = 1;
    let j = 0;
    for (let k = Math.max(MT_N, key.length); k > 0; k--) {
      const prev = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = ((mt[i] ^ Math.imul(prev, 1664525)) + (key[j] >>> 0) + j) >>> 0;
      i++;
      j++;
      if (i >= MT_N) { mt[0] = mt[MT_N - 1]; i = 1; }
      if (j >= key.length) j = 0;
    }
    for (let k = MT_N - 1; k > 0; k--) {
      const prev = mt[i - 1] ^ (mt[i - 1] >>> 30);
      mt[i] = ((mt[i] ^ Math.imul(prev, 1566083941)) - i) >>> 0;
      i++;
      if (i >= MT_N) { mt[0] = mt[MT_N - 1]; i = 1; }
    }
    mt[0] = 0x80000000;
    this.mti = MT_N;
  }

  private twist() {
    const mt = this.mt;
    for (let k = 0; k < MT_N; k++) {
      const y = (mt[k] & 0x80000000) | (mt[(k + 1) % MT_N] & 0x7fffffff);
      mt[k] = mt[(k + MT_M) % MT_N] ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0);
    }
    this.mti = 0;
  }

  nextUint32(): number {
    if (this.mti >= MT_N) this.twist();
    let y = this.mt[this.mti++];
    y ^= y >>> 11;
    y ^= (y << 7) & 0x9d2c5680;
    y ^= (y << 15) & 0xefc60000;
    y ^= y >>> 18;
    return y >>> 0;
  }
}

/**
 * A seed taken from the clock (milliseconds since 1970 mixed with the
 * high-resolution timer), for runs that should differ every time.
 */
export function clockSeed(): number {
  const ms = Date.now();
  const fine = Math.floor((globalThis.performance?.now() ?? 0) * 1000);
  let z = (Math.floor(ms / 0x1_0000_0000) ^ ms ^ Math.imul(fine, 0x9e3779b1)) >>> 0;
  // Final mix (MurmurHash3 fmix32) so nearby times give unrelated seeds.
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
  return (z ^ (z >>> 16)) >>> 0;
}

/** Uses the platform CSPRNG (browser or Node). For live play. */
export class CryptoRandom implements RandomSource {
  private buf = new Uint32Array(256);
  private i = this.buf.length;

  nextUint32(): number {
    if (this.i >= this.buf.length) {
      globalThis.crypto.getRandomValues(this.buf);
      this.i = 0;
    }
    return this.buf[this.i++];
  }
}

/**
 * Plays back a fixed list of raw values, then throws. Used by tests and
 * forced-outcome tools. Any value below the bound of the draw it feeds comes
 * out unchanged, so a script can list the intended integers directly.
 */
export class ScriptedRandom implements RandomSource {
  private i = 0;
  constructor(private readonly values: number[]) {}
  nextUint32(): number {
    if (this.i >= this.values.length) throw new Error(`ScriptedRandom: script exhausted after ${this.values.length} draws`);
    return this.values[this.i++] >>> 0;
  }
  get consumed(): number {
    return this.i;
  }
}

/** Wraps a source and records each raw value it hands out (for transcripts and replay). */
export class RecordingRandom implements RandomSource {
  readonly log: number[] = [];
  constructor(private readonly inner: RandomSource) {}
  nextUint32(): number {
    const v = this.inner.nextUint32();
    this.log.push(v);
    return v;
  }
}
