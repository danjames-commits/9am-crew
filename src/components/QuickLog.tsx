'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { logLift } from '@/app/actions';
import type { Part } from '@/lib/types';
import type { Benchmark } from '@/lib/benchmarks';
import { weightFor } from '@/lib/programming/engine';
import { shortDate } from '@/lib/dates';
import { BenchmarkLogForm } from './BenchmarkLogForm';
import { parseRound } from '@/lib/round-parse';
import { loadBar } from '@/lib/plates';
import { useBar } from '@/lib/useBar';
import { BarBuilder } from './BarBuilder';

type LiftResult = { error?: string; ok?: boolean; isPr?: boolean; at?: number } | null;

export interface QuickLogContext {
  classDate: string;
  today: string;
  movements: { id: number; name: string }[];
  benchmarks: Benchmark[];
  maxes: Record<string, number>;
}

/** The benchmark a part is, for the version being shown (outside versions can differ). */
export function partBenchmark(p: Part, outside: boolean, benchmarks: Benchmark[]) {
  const name = outside && p.outdoor ? (p.outdoor.benchmark ?? p.benchmark) : p.benchmark;
  return name ? (benchmarks.find((b) => b.name === name) ?? null) : null;
}

/** "Log your lift" / "Log your result" right under a part of the workout. */
export function QuickLog({ part, level, outside, ctx, big = false, counterId }: { part: Part; level: number; outside: boolean; ctx: QuickLogContext; big?: boolean; /** The round counter on this screen, to start Rounds from its count. */ counterId?: string }) {
  const bench = partBenchmark(part, outside, ctx.benchmarks);
  // Before the day: say it's a benchmark and that logging opens on the day.
  if (ctx.classDate > ctx.today) {
    return bench ? (
      <div className="bench-ahead small">
        <b>★ Benchmark: {bench.name}.</b> Log your result right here on {shortDate(ctx.classDate).split(' · ')[0]}.
      </div>
    ) : null;
  }
  if (bench) {
    return <QuickBenchmark key={level} bench={bench} level={level} ctx={ctx} big={big} roundText={(outside && part.outdoor ? part.outdoor.versions : part.versions)[level - 1] ?? ''} counterId={counterId} />;
  }
  const lift = part.lift;
  if (!lift) return null;
  const movement = ctx.movements.find((m) => m.name === lift.movement);
  if (!movement) return null;
  return <QuickLift key={level} part={part} level={level} movement={movement} ctx={ctx} big={big} />;
}

/** What the round counter on this screen counted: whole rounds and how far into the next one. */
function counterScore(counterId?: string): { rounds: number; partial?: number[] } {
  if (!counterId) return { rounds: 0 };
  try {
    const st = JSON.parse(localStorage.getItem(`rounds:${counterId}:stations`) ?? 'null');
    if (st?.all?.length) {
      const all = st.all as { n: number; partial: number[] }[];
      const withPartial = all.filter((b) => b.partial.some(Boolean)).pop();
      return { rounds: all.reduce((s, b) => s + b.n, 0), partial: withPartial?.partial };
    }
    return { rounds: Number(localStorage.getItem(`rounds:${counterId}`)) || 0 };
  } catch {
    return { rounds: 0 };
  }
}

/** The round counter's "Save to benchmark" button opens the form below it, filled in. */
export const SAVE_EVENT = 'rounds-save';

function QuickBenchmark({ bench, level, ctx, big, roundText, counterId }: { bench: Benchmark; level: number; ctx: QuickLogContext; big: boolean; roundText: string; counterId?: string }) {
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!counterId) return;
    const go = (e: Event) => {
      if ((e as CustomEvent).detail !== counterId) return;
      setOpen(true);
      setFresh((f) => f + 1);
      setTimeout(() => box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
    };
    window.addEventListener(SAVE_EVENT, go);
    return () => window.removeEventListener(SAVE_EVENT, go);
  }, [counterId]);
  const score = open ? counterScore(counterId) : { rounds: 0 };
  if (!open) {
    return (
      <button type="button" className={`btn ${big ? 'big' : ''} log-btn`} onClick={() => setOpen(true)}>
        + Log your {bench.name} result
      </button>
    );
  }
  return (
    <div className="quick-log stack tight" ref={box}>
      <div className="row between">
        <b>Your {bench.name} result</b>
        <button type="button" className="btn small ghost" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <BenchmarkLogForm key={fresh} benchmarks={[bench]} myLevel={level} today={ctx.today} fixed={{ benchmarkId: bench.id, date: ctx.classDate, level, round: parseRound(roundText), rounds: score.rounds, partial: score.partial }} />
    </div>
  );
}

function QuickLift({ part, level, movement, ctx, big }: { part: Part; level: number; movement: { id: number; name: string }; ctx: QuickLogContext; big: boolean }) {
  const [state, action, pending] = useActionState<LiftResult, FormData>(logLift as (s: LiftResult, f: FormData) => Promise<LiftResult>, null);
  const [open, setOpen] = useState(false);
  const lift = part.lift!;
  const i = level - 1;
  const text = part.versions[i] ?? '';
  const scheme = text.match(/(\d+)\s*[×x]\s*(\d+)/);
  const reps = lift.reps ?? (scheme ? Number(scheme[2]) : 5);
  const planned = weightFor(ctx.maxes[movement.name], lift.pct[i]);
  // Kept in state: after saving, React resets a form to its defaults, which put the planned
  // weight back and made a changed number look unsaved (Dan, Nov 30).
  const [weight, setWeight] = useState(planned != null ? String(planned) : '');
  // What's on the bar, so the weight can be built from plates instead of added up in your head.
  const [bar, setBar] = useBar();
  const [side, setSide] = useState<number[]>(() => (planned != null ? loadBar(planned, 45)?.side ?? [] : []));
  const fromBar = (b: number, s: number[]) => setWeight(String(b + 2 * s.reduce((a, x) => a + x, 0)));
  // Until someone taps a plate, keep the starting stack matched to their saved bar.
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current && planned != null) setSide(loadBar(planned, bar)?.side ?? []);
  }, [bar, planned]);
  const [repsIn, setRepsIn] = useState(String(Math.min(20, reps)));

  if (!open) {
    return (
      <button type="button" className={`btn ${big ? 'big' : ''} log-btn`} onClick={() => setOpen(true)}>
        + Log your {movement.name.toLowerCase()}
      </button>
    );
  }
  return (
    <form action={action} className="quick-log stack tight">
      <div className="row between">
        <b>Log your top set</b>
        <button type="button" className="btn small ghost" onClick={() => setOpen(false)}>
          Close
        </button>
      </div>
      <input type="hidden" name="movement_id" value={movement.id} />
      <input type="hidden" name="logged_on" value={ctx.classDate > ctx.today ? ctx.today : ctx.classDate} />
      <BarBuilder
        bar={bar}
        onBar={(b) => {
          touched.current = true;
          setBar(b);
          fromBar(b, side);
        }}
        side={side}
        onSide={(s) => {
          touched.current = true;
          setSide(s);
          fromBar(bar, s);
        }}
      />
      <div className="row fields">
        <label className="field grow">
          Weight (lb)
          <input
            name="weight"
            type="number"
            inputMode="decimal"
            step="0.5"
            min="1"
            max="1999"
            value={weight}
            onChange={(e) => {
              // Typing a weight rebuilds the stack above, so the two never disagree.
              setWeight(e.target.value);
              touched.current = true;
              const w = Number(e.target.value);
              setSide(w > 0 ? (loadBar(w, bar)?.side ?? []) : []);
            }}
            required
          />
        </label>
        <label className="field" style={{ width: 96 }}>
          Reps
          <input name="reps" type="number" inputMode="numeric" min="1" max="20" value={repsIn} onChange={(e) => setRepsIn(e.target.value)} required />
        </label>
      </div>
      <button className="btn primary" disabled={pending}>
        {pending ? 'Saving…' : 'Save lift'}
      </button>
      {state?.error && <div className="notice bad" role="alert">{state.error}</div>}
      {state?.ok && state.isPr && (
        <div className="notice party" role="status">
          New personal best! The crew has been told.
        </div>
      )}
      {state?.ok && !state.isPr && <div className="notice good" role="status">Saved to My stats.</div>}
    </form>
  );
}
