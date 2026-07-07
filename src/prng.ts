/**
 * Deterministic PRNG used to derive every visual parameter of an identicon:
 * an xmur3-style hash mixes the input bytes into a 32-bit seed, which drives
 * a mulberry32 generator. Not cryptographic — identicons only need a stable,
 * well-spread mapping from input to visuals.
 */

/** Mix bytes into a 32-bit seed (xmur3 hash + finalizer). */
export function xmur3(data: Uint8Array): number {
  let h = 1779033703 ^ data.length;
  for (const byte of data) {
    h = Math.imul(h ^ byte, 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** mulberry32: returns a function yielding floats in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Rng {
  /** Next float in [0, 1). */
  next(): number;
  /** Integer in [0, n). */
  int(n: number): number;
  /** Float in [lo, hi). */
  range(lo: number, hi: number): number;
  /** Uniform pick from a non-empty array. */
  pick<T>(values: readonly T[]): T;
}

export function makeRng(seed: Uint8Array): Rng {
  const next = mulberry32(xmur3(seed));
  return {
    next,
    int: (n) => Math.floor(next() * n),
    range: (lo, hi) => lo + (hi - lo) * next(),
    pick: (values) => values[Math.floor(next() * values.length)]!,
  };
}
