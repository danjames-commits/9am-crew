'use client';
import Link from 'next/link';
import type { Part } from '@/lib/types';
import { aimRange, buildLadder, carryPlan, liftScheme, setPlan, weightFor, type SetLine } from '@/lib/programming/engine';
import { stackAfter } from '@/lib/plates';
import { useBar } from '@/lib/useBar';
import { PlateTable } from './PlateTable';

/**
 * Turns "5×5 @ 76%" into this person's own warm-ups and work sets.
 * `before` is the run of same-lift blocks straight before this one (liftChain): when there
 * is one, this block carries on from what's already on the bar instead of warming up again.
 */
export function YourNumbers({ part, level, maxes, setsId, before = [] }: { part: Part; level: number; maxes: Record<string, number>; setsId?: string; before?: Part[] }) {
  const [bar, setBar] = useBar();
  const lift = part.lift;
  if (!lift) return null;
  const i = level - 1;
  const text = part.versions[i] ?? '';
  const movement = lift.movement;
  const est = maxes[movement];
  const pct = lift.pct[i];
  const { sets, reps } = liftScheme(lift, text);

  const box: React.CSSProperties = { background: 'var(--teal-soft)', color: 'var(--teal-ink)', borderRadius: 12, padding: '10px 12px' };

  if (!est) {
    return (
      <div className="small" style={box}>
        {pct != null ? (
          <>
            Log a recent {movement.toLowerCase()} on <Link href="/lifts">My stats</Link> and your sets will show here in pounds.
          </>
        ) : (
          <>Start light and build up. Afterwards, log your top set on <Link href="/lifts">My stats</Link> so future workouts use your numbers.</>
        )}
      </div>
    );
  }

  if (pct == null) {
    const { low, high } = aimRange(est, reps);
    return (
      <div className="small" style={box}>
        <b>Your numbers</b>
        <br />
        Based on your {movement.toLowerCase()} so far, aim for about <b>{low}–{high} lb</b> for a solid set of {reps}. If it moves well, go up; if not, stay there.
        <PlateTable lines={buildLadder(est, reps, bar)} bar={bar} onBar={setBar} />
      </div>
    );
  }

  const work = weightFor(est, pct)!;

  // The blocks this one carries on from, at this level: back to the first one with a percentage.
  // A "by feel" block has no set weight, so the chain starts again after it.
  const prior: Part[] = [];
  for (let j = before.length - 1; j >= 0 && before[j].lift?.pct[i] != null; j--) prior.unshift(before[j]);

  if (!prior.length) {
    return (
      <div className="small" style={box}>
        <b>Your numbers</b> <span style={{ opacity: 0.8 }}>({pct}% of your {movement.toLowerCase()})</span>
        <PlateTable lines={setPlan(work, sets, reps, bar)} setsId={setsId} bar={bar} onBar={setBar} />
      </div>
    );
  }

  // Lay out the earlier blocks the same way their own cards do, to know what's on the bar now.
  let prevWork = 0;
  const blocks: SetLine[][] = prior.map((p, k) => {
    const w = weightFor(est, p.lift!.pct[i])!;
    const s = liftScheme(p.lift!, p.versions[i] ?? '');
    const lines = k === 0 ? setPlan(w, s.sets, s.reps, bar) : carryPlan(prevWork, w, s.sets, s.reps);
    prevWork = w;
    return lines;
  });
  const start = stackAfter(
    blocks.map((b) => b.map((l) => l.weight)),
    bar,
  );

  return (
    <div className="small" style={box}>
      <b>Your numbers</b> <span style={{ opacity: 0.8 }}>({pct}% of your {movement.toLowerCase()})</span>
      <div className="plate-carry">
        Already on the bar: <b>{start.total} lb</b> from the block before. No new warm-up.
      </div>
      <PlateTable lines={carryPlan(prevWork, work, sets, reps)} setsId={setsId} bar={bar} onBar={setBar} start={start} />
    </div>
  );
}
