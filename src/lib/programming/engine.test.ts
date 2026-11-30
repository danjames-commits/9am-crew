import { describe, expect, it } from 'vitest';
import { cyclePlan, cyclePosition, suggestWorkout, estimateMax, weightFor, conditioningOptions } from './engine';
import { classDays, nextClassDate, addDays } from '../dates';

describe('cycle', () => {
  it('6 weeks: three build weeks, ease off, heavy, test', () => {
    const plan = cyclePlan(6);
    expect(plan.map((w) => w.kind)).toEqual(['build', 'build', 'build', 'deload', 'build', 'test']);
    expect(plan.map((w) => w.pct)).toEqual([65, 71, 76, 60, 82, 0]);
    expect(plan.map((w) => `${w.sets}x${w.reps}`).slice(0, 5)).toEqual(['3x8', '4x6', '5x5', '3x5', '5x3']);
  });

  it('works for other lengths', () => {
    for (let n = 4; n <= 12; n++) {
      const plan = cyclePlan(n);
      expect(plan).toHaveLength(n);
      expect(plan[n - 1].kind).toBe('test');
      const builds = plan.filter((w) => w.kind === 'build').map((w) => w.pct);
      expect([...builds].sort((a, b) => a - b)).toEqual(builds); // only goes up
    }
  });

  it('finds the week and cycle for a date', () => {
    expect(cyclePosition('2026-10-23', '2026-10-05', 6)).toMatchObject({ cycle: 1, week: { index: 2 } });
    expect(cyclePosition('2026-11-16', '2026-10-05', 6)).toMatchObject({ cycle: 2, week: { index: 0 } });
    expect(cyclePosition('2026-10-01', '2026-10-05', 6).started).toBe(false);
  });
});

describe('suggested workouts', () => {
  const base = { cycleStart: '2026-10-05', cycleWeeks: 6 };

  it('builds every weekday for a whole cycle with three levels each', () => {
    for (const d of classDays('2026-10-05', 30)) {
      const w = suggestWorkout({ ...base, date: d });
      expect(w.parts.length).toBeGreaterThanOrEqual(3);
      for (const p of w.parts) {
        expect(p.versions).toHaveLength(3);
        p.versions.forEach((v) => expect(v.trim().length).toBeGreaterThan(5));
      }
    }
  });

  it('Friday squat week 3 matches the plan', () => {
    const w = suggestWorkout({ ...base, date: '2026-10-23' });
    const s = w.parts.find((p) => p.kind === 'strength')!;
    expect(s.title).toBe('Back squat 5×5');
    expect(s.lift!.pct).toEqual([66, 76, 81]);
    expect(s.versions[0]).toBe('Back squat 5×5 @ 66%');
    expect(w.why).toMatch(/4×6 @ 71%/);
  });

  it('Thursday has no heavy lifting', () => {
    const w = suggestWorkout({ ...base, date: '2026-10-22' });
    expect(w.parts.some((p) => p.kind === 'strength')).toBe(false);
    expect(w.focus).toMatch(/Easy/);
  });

  it('swap steps through options and wraps around', () => {
    const d = '2026-10-23';
    const n = conditioningOptions(d).length;
    const names = Array.from({ length: n + 1 }, (_, i) => suggestWorkout({ ...base, date: d, swap: i }).parts.find((p) => p.kind === 'conditioning')!.title);
    expect(new Set(names.slice(0, n)).size).toBe(n);
    expect(names[n]).toBe(names[0]);
  });

  it('conditioning rotates week to week', () => {
    const a = suggestWorkout({ ...base, date: '2026-10-23' }).title;
    const b = suggestWorkout({ ...base, date: addDays('2026-10-23', 7) }).title;
    expect(a).not.toBe(b);
  });

  it('adjusting changes every level', () => {
    const w = suggestWorkout({ ...base, date: '2026-10-23', adjust: 5 });
    expect(w.parts.find((p) => p.kind === 'strength')!.lift!.pct).toEqual([71, 81, 86]);
  });

  it('test week asks for a new best', () => {
    const w = suggestWorkout({ ...base, date: '2026-11-13' });
    expect(w.parts.find((p) => p.kind === 'strength')!.label).toMatch(/test/);
  });

  it('refuses weekends', () => {
    expect(() => suggestWorkout({ ...base, date: '2026-10-17' })).toThrow();
  });
});

describe('member weights', () => {
  it('estimates best and rounds to 5 lb', () => {
    expect(estimateMax(205, 1)).toBe(205);
    expect(Math.round(estimateMax(150, 5))).toBe(175);
    expect(weightFor(205, 76)).toBe(155);
    expect(weightFor(undefined, 76)).toBeNull();
    expect(weightFor(205, null)).toBeNull();
  });
});

describe('next class', () => {
  it('today before 10am on a weekday, otherwise next weekday', () => {
    // 2026-10-15 is a Thursday. Halifax is UTC-3.
    expect(nextClassDate(new Date('2026-10-15T11:30:00Z'))).toBe('2026-10-15'); // 8:30 local
    expect(nextClassDate(new Date('2026-10-15T14:00:00Z'))).toBe('2026-10-16'); // 11:00 local
    expect(nextClassDate(new Date('2026-10-16T22:00:00Z'))).toBe('2026-10-19'); // Fri evening → Mon
    expect(nextClassDate(new Date('2026-10-15T14:00:00Z'), 14)).toBe('2026-10-15'); // 11:00 local, Today page
    expect(nextClassDate(new Date('2026-10-15T17:30:00Z'), 14)).toBe('2026-10-16'); // 2:30 PM local
    expect(nextClassDate(new Date('2026-10-18T12:00:00Z'))).toBe('2026-10-19'); // Sunday
  });
});

import { setPlan, aimRange } from './engine';

describe('your numbers', () => {
  it('lays out warm-ups and work sets in your own pounds', () => {
    expect(setPlan(155, 5, 5)).toEqual([
      { label: 'Warm-up', weight: 60, reps: 5, sets: 1 },
      { label: 'Warm-up', weight: 95, reps: 3, sets: 1 },
      { label: 'Warm-up', weight: 125, reps: 2, sets: 1 },
      { label: 'Work', weight: 155, reps: 5, sets: 5 },
    ]);
  });
  it('light work weights start from the empty bar', () => {
    const plan = setPlan(65, 3, 8);
    expect(plan[0]).toEqual({ label: 'Warm-up', weight: null, reps: 5, sets: 1 });
    expect(plan[plan.length - 1]).toEqual({ label: 'Work', weight: 65, reps: 8, sets: 3 });
  });
  it('find-your-5 days suggest a sensible range', () => {
    expect(aimRange(205, 5)).toEqual({ low: 155, high: 170 });
  });
  it('suggested workouts carry sets and reps', () => {
    const s = suggestWorkout({ cycleStart: '2026-10-19', cycleWeeks: 6, date: '2026-10-30' }).parts.find((p) => p.kind === 'strength')!;
    expect(s.lift).toMatchObject({ movement: 'Back squat', sets: 4, reps: 6 });
  });
});

import { liftPart, liftPct } from './engine';

describe('lift settings write the words', () => {
  it('percent lifts: text, title and numbers come from one place', () => {
    const p = liftPart({ movement: 'Deadlift', mode: 'percent', sets: 3, reps: 5, pct: liftPct(80), note: 'Brace before every rep' });
    expect(p.title).toBe('Deadlift 3×5');
    expect(p.lift!.pct).toEqual([70, 80, 85]);
    expect(p.versions[0]).toBe('Deadlift 3×5 @ 70%\nBrace before every rep');
    expect(p.versions[1]).toBe('Deadlift 3×5 @ 80%\nBrace before every rep');
    expect(p.versions[2]).toBe('Deadlift 3×5 @ 85%\nBrace before every rep');
  });
  it('build-to-a-set lifts', () => {
    const p = liftPart({ movement: 'Front squat', mode: 'build', reps: 3, pct: [null, null, null] });
    expect(p.title).toBe('Front squat: find your 3');
    expect(p.versions[0]).toMatch(/^Front squat: build over 5 sets to a solid set of 3/);
    expect(p.versions[2]).toMatch(/^Front squat: build over 6 sets to a heavy set of 3/);
  });
  it('the planned strength part still reads the same', () => {
    const s = suggestWorkout({ cycleStart: '2026-10-05', cycleWeeks: 6, date: '2026-10-23' }).parts.find((p) => p.kind === 'strength')!;
    expect(s.versions[1]).toBe('Back squat 5×5 @ 76%');
    expect(s.lift!.mode).toBe('percent');
  });
});

import { positionOn, nextCycle, builtInDays, type SavedCycle, type Schedule } from './engine';

describe('planned cycles', () => {
  const planned: SavedCycle = {
    id: 1,
    start_date: '2026-11-30',
    name: 'Deadlift and pull-ups',
    why: 'Goal lifts get more attention.',
    goals: ['First strict pull-up'],
    weeks: [
      { kind: 'build', label: 'Base', pct: 68, sets: 4, reps: 6 },
      { kind: 'build', label: 'Build', pct: 74, sets: 5, reps: 5 },
      { kind: 'deload', label: 'Holidays', pct: 60, sets: 3, reps: 5 },
      { kind: 'build', label: 'Heavy', pct: 80, sets: 5, reps: 3 },
      { kind: 'test', label: 'Test', pct: 0, sets: 0, reps: 3 },
    ],
    days: { ...builtInDays(), 1: { focus: 'Front squat · steady', style: 'amrap', lift: 'Front squat', skill: 'pullup', notes: 'Add a carry' } },
  };
  const schedule: Schedule = { cycleStart: '2026-10-19', cycleWeeks: 6, goals: ['Row 2 km'], cycles: [planned] };

  it('built-in cycle 1 runs until the planned cycle starts', () => {
    const p = positionOn('2026-11-27', schedule);
    expect(p).toMatchObject({ cycle: 1, totalWeeks: 6, week: { index: 5, kind: 'test' } });
    expect(p.resolved.saved).toBeNull();
    expect(p.resolved.goals).toEqual(['Row 2 km']);
  });

  it('the planned cycle takes over with its own weeks, days and goals', () => {
    const p = positionOn('2026-12-16', schedule);
    expect(p).toMatchObject({ cycle: 2, totalWeeks: 5, week: { index: 2, kind: 'deload', label: 'Holidays' } });
    expect(p.resolved.name).toBe('Deadlift and pull-ups');
    expect(p.resolved.goals).toEqual(['First strict pull-up']);
    expect(p.resolved.end).toBe('2027-01-04');
  });

  it('after a planned cycle, the built-in pattern carries on', () => {
    const p = positionOn('2027-01-04', schedule);
    expect(p).toMatchObject({ cycle: 3, totalWeeks: 6, week: { index: 0 } });
    expect(p.resolved.start).toBe('2027-01-04');
    expect(nextCycle('2026-11-02', schedule).name).toBe('Deadlift and pull-ups');
  });

  it('a planned cycle starting mid-way cuts the built-in one short', () => {
    const early = { ...schedule, cycles: [{ ...planned, start_date: '2026-11-16' }] };
    expect(positionOn('2026-11-13', early)).toMatchObject({ cycle: 1, totalWeeks: 4 });
    expect(positionOn('2026-11-16', early).resolved.saved?.id).toBe(1);
  });

  it('suggestions follow the planned cycle', () => {
    const mon = suggestWorkout({ date: '2026-12-07', schedule });
    const s = mon.parts.find((p) => p.kind === 'strength')!;
    expect(s.lift).toMatchObject({ movement: 'Front squat', sets: 5, reps: 5, pct: [64, 74, 79] });
    expect(mon.parts.some((p) => p.kind === 'skill')).toBe(true);
    expect(mon.parts[0].versions[0]).toMatch(/goblet squats/);
    expect(mon.focus).toBe('Front squat · steady');
    expect(mon.why).toMatch(/Deadlift and pull-ups.*week 2 of 5.*Add a carry/);
    const test = suggestWorkout({ date: '2026-12-28', schedule }).parts.find((p) => p.kind === 'strength')!;
    expect(test.lift!.mode).toBe('build');
  });
});

import { nextTestIndex } from './engine';

describe('next test week', () => {
  const kinds = ['test', 'build', 'build', 'build', 'build', 'build', 'deload', 'test', 'deload'] as const;
  const weeks = kinds.map((kind) => ({ kind }));

  it('finds the test week coming up, not the first one', () => {
    expect(nextTestIndex(weeks, 0)).toBe(0);
    expect(nextTestIndex(weeks, 1)).toBe(7);
    expect(nextTestIndex(weeks, 7)).toBe(7);
  });

  it('returns -1 once the last test week has passed', () => {
    expect(nextTestIndex(weeks, 8)).toBe(-1);
    expect(nextTestIndex([{ kind: 'build' }], 0)).toBe(-1);
  });
});

import { liftChain, liftScheme, carryPlan } from './engine';

describe('back-to-back blocks of the same lift', () => {
  const sq = { lift: { movement: 'Back squat' } };
  const dl = { lift: { movement: 'Deadlift' } };
  const other = {};
  it('a block carries on from the same lift straight before it', () => {
    expect(liftChain([other, sq, sq], 2)).toEqual([sq]);
    expect(liftChain([sq, sq, sq], 2)).toEqual([sq, sq]);
    expect(liftChain([{ lift: { movement: 'back squat ' } }, sq], 1)).toHaveLength(1);
  });
  it('a different lift, or the same lift with something in between, starts fresh', () => {
    expect(liftChain([sq, dl], 1)).toEqual([]);
    expect(liftChain([sq, other, sq], 2)).toEqual([]);
    expect(liftChain([sq], 0)).toEqual([]);
    expect(liftChain([sq, other], 1)).toEqual([]);
  });
  it('reads sets and reps from the plan, then the text', () => {
    expect(liftScheme({ sets: 2, reps: 3 }, '')).toEqual({ sets: 2, reps: 3 });
    expect(liftScheme({}, 'Back squat 5×5')).toEqual({ sets: 5, reps: 5 });
    expect(liftScheme({}, '1 set of 2')).toEqual({ sets: 1, reps: 2 });
  });
  it('a carried-on block is just the work, no warm-up ramp', () => {
    expect(carryPlan(230, 260, 1, 2)).toEqual([{ label: 'Work', weight: 260, reps: 2, sets: 1 }]);
    expect(carryPlan(260, 210, 3, 5)).toEqual([{ label: 'Work', weight: 210, reps: 5, sets: 3 }]);
  });
});
