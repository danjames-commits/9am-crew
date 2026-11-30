import { describe, expect, it } from 'vitest';
import { loadBar, plateChange, planLoads } from './plates';

describe('loading the bar', () => {
  it('uses big plates, with at most one small one on the outside', () => {
    expect(loadBar(85)).toEqual({ side: [15, 5], total: 85 });
    expect(loadBar(115)).toEqual({ side: [35], total: 115 });
    expect(loadBar(145)).toEqual({ side: [45, 5], total: 145 });
    expect(loadBar(225)).toEqual({ side: [45, 45], total: 225 });
    expect(loadBar(150)).toEqual({ side: [35, 15, 2.5], total: 150 }); // not 45 + 5 + 2.5
    expect(loadBar(140)).toEqual({ side: [45, 2.5], total: 140 });
    expect(loadBar(45)).toEqual({ side: [], total: 45 });
  });
  it('never puts two small plates together or a small one on its own', () => {
    expect(loadBar(60)).toEqual({ side: [10], total: 65 }); // not 5 + 2.5
    expect(loadBar(47)).toEqual({ side: [], total: 45 }); // not a lone 1
    expect(loadBar(152.5)?.side.filter((p) => p <= 5).length).toBeLessThanOrEqual(1);
    for (let w = 45; w <= 400; w += 2.5) {
      const side = loadBar(w)!.side;
      const small = side.filter((p) => p <= 5);
      expect(small.length).toBeLessThanOrEqual(1);
      if (small.length) expect(side.indexOf(small[0])).toBe(side.length - 1);
      if (small.length) expect(side.length).toBeGreaterThan(1);
      expect([...side].sort((a, b) => b - a)).toEqual(side);
    }
  });
  it('handles other bars and light weights', () => {
    expect(loadBar(65, 35)?.side).toEqual([15]);
    expect(loadBar(30)).toBeNull();
  });
  it('says what comes off and goes on between sets', () => {
    expect(plateChange([45], [45, 5])).toEqual({ off: [], on: [5] });
    expect(plateChange([15, 5], [35])).toEqual({ off: [15, 5], on: [35] });
  });
  it('builds up by only adding plates, like Dan loads a deadlift', () => {
    // Deadlift at 170: warm-ups 70, 100, 135.
    expect(planLoads([70, 100, 135, 170]).map((l) => l && [l.side, l.total])).toEqual([
      [[15], 75],
      [[15, 10], 95],
      [[15, 10, 25], 145],
      [[15, 10, 25, 10, 2.5], 170],
    ]);
  });
  it('never takes plates off, hits the work weight, keeps the small plate last', () => {
    for (const work of [95, 135, 145, 170, 185, 225, 255, 275, 315, 365, 405]) {
      const warm = [0.4, 0.6, 0.8].map((f) => Math.round((work * f) / 5) * 5).filter((w) => w > 45 && w < work);
      const loads = planLoads([null, ...warm, work]);
      const work_ = loads[loads.length - 1]!;
      expect(work_.total).toBe(work);
      for (let i = 2; i < loads.length; i++) expect(loads[i]!.side.slice(0, loads[i - 1]!.side.length)).toEqual(loads[i - 1]!.side);
      const small = work_.side.filter((p) => p <= 5);
      expect(small.length).toBeLessThanOrEqual(1);
      if (small.length) expect(work_.side[work_.side.length - 1]).toBe(small[0]);
    }
  });
});

import { carryLoads, stackAfter, extraPlates, planLoads as plan2 } from './plates';

describe('carrying on from the block before', () => {
  it('what is on the bar after the lighter sets is their work set', () => {
    const first = [95, 145, 195, 230];
    const after = stackAfter([first]);
    expect(after.total).toBe(230);
    expect(after.side).toEqual(plan2(first)[3]!.side);
  });
  it('the top set builds on that stack instead of starting over', () => {
    const start = stackAfter([[95, 145, 195, 230]]);
    const [top] = carryLoads(start.side, [260]);
    expect(top!.total).toBe(260);
    // Keeps the big plates that are already on.
    const big = start.side.filter((p) => p > 5);
    expect(top!.side.slice(0, big.length)).toEqual(big);
  });
  it('going lighter takes plates off', () => {
    const start = stackAfter([[95, 145, 195, 230]]);
    const [back] = carryLoads(start.side, [185]);
    expect(back!.total).toBe(185);
  });
  it('a third block carries on from the second', () => {
    expect(stackAfter([[95, 145, 195, 230], [260], [275]]).total).toBe(275);
  });
  it('lists only the plates you still need', () => {
    expect(extraPlates([25, 25, 25, 15, 2.5], [25, 25, 25, 15, 15, 2.5])).toEqual([15]);
    expect(extraPlates([45, 45], [45])).toEqual([]);
  });
});
