import { describe, expect, it } from 'vitest';
import { createRng, hash2, mixSeed } from '../src/index';

describe('createRng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = createRng(123);
    const b = createRng(123);
    for (let i = 0; i < 32; i += 1) {
      expect(a.next()).toBe(b.next());
    }
  });

  it('produces different sequences for different seeds', () => {
    const a = createRng(1);
    const b = createRng(2);
    const left = Array.from({ length: 8 }, () => a.next());
    const right = Array.from({ length: 8 }, () => b.next());
    expect(left).not.toEqual(right);
  });

  it('yields floats in [0, 1)', () => {
    const rng = createRng(0xdeadbeef);
    for (let i = 0; i < 500; i += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('range stays within [min, max)', () => {
    const rng = createRng(9);
    for (let i = 0; i < 200; i += 1) {
      const value = rng.range(-2.5, 4.25);
      expect(value).toBeGreaterThanOrEqual(-2.5);
      expect(value).toBeLessThan(4.25);
    }
  });

  it('int stays within the inclusive bounds and can hit both ends', () => {
    const rng = createRng(77);
    const seen = new Set<number>();
    for (let i = 0; i < 400; i += 1) {
      const value = rng.int(1, 3);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(3);
      seen.add(value);
    }
    expect(seen).toEqual(new Set([1, 2, 3]));
  });

  it('chance respects the extreme probabilities', () => {
    const rng = createRng(5);
    for (let i = 0; i < 50; i += 1) {
      expect(rng.chance(0)).toBe(false);
      expect(rng.chance(1)).toBe(true);
    }
  });
});

describe('hash2', () => {
  it('is deterministic and returns floats in [0, 1)', () => {
    expect(hash2(3, 7, 11)).toBe(hash2(3, 7, 11));
    for (let x = 0; x < 16; x += 1) {
      for (let y = 0; y < 16; y += 1) {
        const value = hash2(x, y, 0x1234);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(1);
      }
    }
  });

  it('varies with coordinates and seed', () => {
    const samples = new Set<number>();
    for (let x = 0; x < 8; x += 1) {
      for (let y = 0; y < 8; y += 1) {
        samples.add(hash2(x, y, 1));
      }
    }
    expect(samples.size).toBe(64);
    expect(hash2(1, 2, 3)).not.toBe(hash2(2, 1, 3));
    expect(hash2(1, 2, 3)).not.toBe(hash2(1, 2, 4));
  });
});

describe('mixSeed', () => {
  it('returns an unsigned 32-bit seed', () => {
    expect(mixSeed(0)).toBe(0);
    expect(mixSeed(5)).toBe(5);
    for (const seed of [1, 42, 0xffffffff, 0x80000000]) {
      for (const derived of [mixSeed(seed, 1), mixSeed(seed, 0x1234, 0xabcd)]) {
        expect(Number.isInteger(derived)).toBe(true);
        expect(derived).toBeGreaterThanOrEqual(0);
        expect(derived).toBeLessThanOrEqual(0xffffffff);
      }
    }
  });

  it('is deterministic, order-sensitive, and depends on every salt', () => {
    expect(mixSeed(7, 1, 2)).toBe(mixSeed(7, 1, 2));
    expect(mixSeed(7, 1, 2)).not.toBe(mixSeed(7, 2, 1));
    expect(mixSeed(7, 1, 2)).not.toBe(mixSeed(7, 1, 3));
    expect(mixSeed(7, 1)).not.toBe(mixSeed(8, 1));
  });
});
