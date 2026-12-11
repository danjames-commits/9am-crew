'use client';
import { useEffect, useState } from 'react';
import { BARS, carryLoads, extraPlates, planLoads, plateChange, plateList, type Loading } from '@/lib/plates';

const sumOf = (ps: number[]) => ps.reduce((a, b) => a + b, 0);

interface Line {
  label: string;
  weight: number | null;
  reps: number;
  sets: number;
}

export const LOOK: Record<string, { h: number; w: number; fill: string; ink: string }> = {
  '45': { h: 60, w: 9, fill: '#2f6fdb', ink: '#fff' },
  '35': { h: 55, w: 8, fill: '#f2b705', ink: '#221829' },
  '25': { h: 50, w: 7, fill: '#3a9a4a', ink: '#fff' },
  '15': { h: 44, w: 6, fill: '#e6e2d8', ink: '#221829' },
  '10': { h: 38, w: 5, fill: '#2b2b2b', ink: '#fff' },
  '5': { h: 30, w: 5, fill: '#d7262f', ink: '#fff' },
  '2.5': { h: 24, w: 4, fill: '#7d8a91', ink: '#fff' },
  '1': { h: 19, w: 4, fill: '#b9c0c4', ink: '#221829' },
};

/** A small plate chip in the plate's colour. */
export function Plate({ p, n }: { p: number; n?: number }) {
  const look = LOOK[String(p)];
  return (
    <span className="plate-chip" style={{ background: look.fill, color: look.ink }}>
      {n ? `${n} × ` : ''}
      {p}
    </span>
  );
}

/**
 * The sets, each with what to put on the bar (per side) next to it, and a "Grab" list of
 * the plates the block needs. A block that carries on from the one before (`start` is
 * already on the bar) only lists the plates still to fetch, and its first row says what
 * to change from that stack.
 */
export function PlateTable({
  lines,
  setsId,
  bar,
  onBar,
  start,
}: {
  lines: Line[];
  setsId?: string;
  bar: number;
  onBar: (b: number) => void;
  start?: Loading;
}) {
  const weights = lines.map((l) => l.weight);
  // A build day's extra tries each need their exact weight: plan up to the first try, then add on.
  const firstTry = lines.findIndex((l) => l.label === 'Try');
  const loads = start
    ? carryLoads(start.side, weights, bar)
    : firstTry >= 0 && firstTry < lines.length - 1
      ? (() => {
          const head = planLoads(weights.slice(0, firstTry + 1), bar);
          const from = head[firstTry]?.side ?? [];
          return [...head, ...carryLoads(from, weights.slice(firstTry + 1), bar)];
        })()
      : planLoads(weights, bar);
  // The heaviest set's stack is everything to grab (two of each, one per side), less what's already on.
  const fullest = loads.reduce<number[]>((acc, l) => (l && sumOf(l.side) > sumOf(acc) ? l.side : acc), []);
  const need = start ? extraPlates(start.side, fullest) : fullest;
  const grab = [...new Set(need)].sort((a, b) => b - a).map((p) => ({ p, n: need.filter((x) => x === p).length * 2 }));
  const pickBar = onBar;

  return (
    <>
      {lines.some((l) => l.weight != null) && (
        <div className="plate-bars" role="group" aria-label="Bar weight">
          <span>Bar</span>
          {BARS.map((b) => (
            <button key={b} type="button" aria-pressed={bar === b} onClick={() => pickBar(b)}>
              {b} lb
            </button>
          ))}
        </div>
      )}
      {grab.length > 0 && (
        <div className="plate-grab" aria-label={`Plates to grab: ${grab.map((g) => `${g.n} × ${g.p}`).join(', ')}`}>
          <span className="plate-grab-label">Grab</span>
          {grab.map((g) => (
            <Plate key={g.p} p={g.p} n={g.n} />
          ))}
        </div>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6 }}>
        <tbody>
          {lines.map((l, k) => {
            const load = loads[k];
            const prevSide = k > 0 ? loads[k - 1]?.side ?? [] : start?.side ?? [];
            const add = load && l.weight != null && l.weight >= bar ? plateChange(prevSide, load.side) : null;
            const same = !!start && k === 0 && add != null && !add.on.length && !add.off.length;
            return (
              <tr key={k} style={{ borderTop: k ? '1px solid color-mix(in srgb, currentColor 18%, transparent)' : 'none', fontWeight: l.label === 'Work' || l.label === 'Try' ? 800 : 500 }}>
                <td style={{ padding: '6px 0' }}>
                  {l.label}
                  {add && (add.on.length > 0 || add.off.length > 0) && (
                    <span
                      className="plate-add"
                      aria-label={`Each side: ${[add.off.length ? `take off ${plateList(add.off)}` : '', add.on.length ? `add ${plateList(add.on)}` : ''].filter(Boolean).join(', ')}`}
                    >
                      {add.off.length > 0 && <span className="plate-off">off {plateList(add.off)}{add.on.length ? ',' : ''}</span>}
                      {add.on.length > 0 && <span>{prevSide.length ? 'add' : 'each side'}</span>}
                      {add.on.map((p, i) => (
                        <Plate key={i} p={p} />
                      ))}
                    </span>
                  )}
                  {same && <span className="plate-add">same bar</span>}
                </td>
                <td style={{ padding: '6px 0', textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {l.sets > 1 ? `${l.sets} sets × ` : ''}
                  {l.reps} {l.reps === 1 ? 'rep' : 'reps'} @{l.weight == null ? 'empty bar' : `${load && l.weight >= bar ? load.total : l.weight} lb`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {setsId && <SetBoxes id={setsId} work={lines.find((l) => l.label === 'Work')} />}
    </>
  );
}

/** Workout mode: one box per work set, tap to tick it off. */
function SetBoxes({ id, work }: { id: string; work?: Line }) {
  const key = `sets-done:${id}`;
  const [done, setDone] = useState(0);
  useEffect(() => {
    try {
      setDone(Number(localStorage.getItem(key)) || 0);
    } catch {}
  }, [key]);
  if (!work || work.sets < 2) return null;
  const tap = (n: number) => {
    // Tapping the last ticked set unticks it; any other set ticks everything up to it.
    const next = n === done ? n - 1 : n;
    setDone(next);
    try {
      localStorage.setItem(key, String(next));
    } catch {}
  };
  return (
    <div className="set-boxes" role="group" aria-label={`${work.sets} sets of ${work.reps}, ${done} done`}>
      {Array.from({ length: work.sets }, (_, k) => (
        <button key={k} type="button" aria-pressed={k < done} onClick={() => tap(k + 1)}>
          <span>Set {k + 1}</span>
          <b>
            {work.reps} {work.reps === 1 ? 'rep' : 'reps'}
          </b>
        </button>
      ))}
    </div>
  );
}
