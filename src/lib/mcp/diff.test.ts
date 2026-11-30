import { describe, expect, it } from 'vitest';
import type { Part } from '../types';
import { validateChanges, type ChangeContext } from './changes';
import { previewText } from './diff';

const MOVES = ['Back squat', 'Front squat', 'Deadlift', 'Bench press', 'Strict press', 'Push press', 'Power clean', 'Snatch', 'Squat clean & jerk'];

const long = (s: string) => `${s}: ` + 'Row 500 m, then 15 wall balls, 10 box jumps and 5 burpees. Rest 1 minute between rounds and keep the pace even. '.repeat(3);
const conditioning: Part = { kind: 'conditioning', label: 'Conditioning', title: 'Row intervals', versions: [long('Steady'), long('Strong'), long('Full')] };
const warmup: Part = { kind: 'warmup', label: 'Warm-up', title: 'Row and move', versions: ['Row 4 min', 'Row 5 min', 'Row 5 min'] };

function dayOn(date: string) {
  return { status: 'published' as const, updated_at: 'u-' + date, title: 'Engine day', focus: 'Engine', why: 'Fitness', parts: [warmup, conditioning] };
}

function ctxFor(dates: string[]): ChangeContext {
  return { today: '2026-10-26', lifts: MOVES, days: Object.fromEntries(dates.map((d) => [d, dayOn(d)])), notes: {}, todayHasEntries: false, commentCounts: {}, cycles: {} };
}

function strongChanged(date: string) {
  const d = dayOn(date);
  const versions = [...conditioning.versions] as Part['versions'];
  versions[1] = versions[1].replace('15 wall balls', '20 wall balls');
  return { kind: 'put_day', date, title: d.title, focus: d.focus, why: d.why, parts: [warmup, { ...conditioning, versions }] };
}

describe('previewText', () => {
  it('shows only the changed level', () => {
    const r = validateChanges([strongChanged('2026-11-05')], ctxFor(['2026-11-05']));
    const text = previewText(r.items);
    expect(text).toMatch(/Part 2.*L2 Strong: .* → /);
    expect(text).toContain('20 wall balls');
    expect(text).not.toMatch(/L[13] /);
    expect(text).not.toMatch(/title|focus|why/);
  });

  it('stays short for a 20-day change', () => {
    const dates: string[] = [];
    for (let d = new Date('2026-11-02T12:00:00Z'); dates.length < 20; d.setUTCDate(d.getUTCDate() + 1)) {
      if (d.getUTCDay() >= 1 && d.getUTCDay() <= 5) dates.push(d.toISOString().slice(0, 10));
    }
    const r = validateChanges(dates.map(strongChanged), ctxFor(dates));
    expect(r.ok).toBe(true);
    const text = previewText(r.items);
    expect(text.match(/L2 Strong/g)).toHaveLength(20);
    // Rule warnings (marked !) are extra lines; the change lines themselves stay short.
    expect(text.split('\n').filter((l) => !l.startsWith('  ! ')).join('\n').length).toBeLessThan(8000);
  });

  it('describes a new day', () => {
    const r = validateChanges([{ ...strongChanged('2026-11-05'), status: 'draft' }], ctxFor([]));
    const text = previewText(r.items);
    expect(text).toContain('new day: Engine day (draft)');
    expect(text).toContain('Row intervals');
  });

  it('lists problems', () => {
    const r = validateChanges([strongChanged('2026-10-20')], ctxFor([]));
    expect(previewText(r.items)).toMatch(/✗ .*past/);
  });
});

describe('back-to-back same-lift blocks in previews', () => {
  const sq = (title: string, pct: [number, number, number], text: string, minutes: number, sets: number, reps: number): Part => ({
    kind: 'strength',
    label: 'Strength',
    title,
    minutes,
    versions: [text, text, text],
    lift: { movement: 'Back squat', pct, sets, reps },
  });
  const lighter = sq('Lighter sets', [70, 75, 75], 'Back squat: 2 sets of 3', 6, 2, 3);
  const top = sq('Top set', [80, 85, 85], 'Back squat: 1 set of 2', 8, 1, 2);
  const put = (date: string, parts: Part[]) => ({ kind: 'put_day', date, title: 'Squat day', focus: 'Squat', why: 'Strength', parts });

  it('names the linked blocks on a new day', () => {
    const r = validateChanges([put('2026-11-02', [warmup, lighter, top, conditioning])], ctxFor([]));
    expect(previewText(r.items)).toMatch(/linked: Parts 2, 3 are back-to-back back squat blocks/);
  });

  it('refuses a day that splits the same lift, and says the link is gone', () => {
    const ctx = ctxFor([]);
    ctx.days['2026-11-02'] = { status: 'published', updated_at: 'u', title: 'Squat day', focus: 'Squat', why: 'Strength', parts: [warmup, lighter, top, conditioning] };
    const r = validateChanges([put('2026-11-02', [warmup, lighter, conditioning, top])], ctx);
    expect(r.ok).toBe(false);
    expect(previewText(r.items)).toMatch(/✗ .*back squat again after "Lighter sets"/);
  });

  it('says when an edit unlinks blocks', () => {
    const ctx = ctxFor([]);
    ctx.days['2026-11-02'] = { status: 'published', updated_at: 'u', title: 'Squat day', focus: 'Squat', why: 'Strength', parts: [warmup, lighter, top, conditioning] };
    const r = validateChanges([put('2026-11-02', [warmup, lighter, conditioning])], ctx);
    expect(previewText(r.items)).toMatch(/no longer linked: Parts 2, 3/);
  });
});
