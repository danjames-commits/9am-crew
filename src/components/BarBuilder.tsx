'use client';
import { BARS, GYM_PLATES } from '@/lib/plates';
import { LOOK } from './PlateTable';

/**
 * Logging a lift by what's on the bar: pick the bar, tap the plates on one side, and it
 * adds them up (Dan, Dec 4). Tap a plate in the stack to take it off.
 */
export function BarBuilder({ bar, onBar, side, onSide }: { bar: number; onBar: (b: number) => void; side: number[]; onSide: (s: number[]) => void }) {
  const total = bar + 2 * side.reduce((a, b) => a + b, 0);
  return (
    <div className="bar-builder">
      <div className="plate-bars" role="group" aria-label="Bar weight">
        <span>Bar</span>
        {BARS.map((b) => (
          <button key={b} type="button" aria-pressed={bar === b} onClick={() => onBar(b)}>
            {b} lb
          </button>
        ))}
      </div>
      <div className="bb-stack" aria-live="polite">
        <span className="bb-label">Each side</span>
        {side.length ? (
          side.map((p, i) => (
            <button
              key={i}
              type="button"
              className="plate-chip bb-on"
              style={{ background: LOOK[String(p)].fill, color: LOOK[String(p)].ink }}
              aria-label={`Take a ${p} off`}
              onClick={() => onSide(side.filter((_, j) => j !== i))}
            >
              {p} ✕
            </button>
          ))
        ) : (
          <span className="muted small">Just the bar</span>
        )}
        <b className="bb-total">= {total} lb</b>
      </div>
      <div className="bb-add" role="group" aria-label="Add a plate to each side">
        {GYM_PLATES.map((p) => (
          <button key={p} type="button" className="plate-chip" style={{ background: LOOK[String(p)].fill, color: LOOK[String(p)].ink }} onClick={() => onSide([...side, p])}>
            + {p}
          </button>
        ))}
        {side.length > 0 && (
          <button type="button" className="btn small ghost" onClick={() => onSide([])}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
