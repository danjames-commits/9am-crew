'use client';
import { useEffect, useRef, useState, type HTMLAttributes } from 'react';
import { firstName } from '@/lib/ui';
import { checkPoll, POLL_MAX_OPTIONS, POLL_OPTION_MAX, POLL_QUESTION_MAX, tally, type Poll, type PollVote } from '@/lib/polls';
import { Icon } from './Icon';

/** A poll in the chat: tap an answer to vote, see the results as they come in. */
export function PollCard({
  question,
  poll,
  votes,
  meId,
  who,
  canClose,
  names,
  headProps,
  onVote,
  onClose,
}: {
  question: string;
  /** Undefined while the poll's answers are still loading. */
  poll: Poll | undefined;
  votes: PollVote[];
  meId: string;
  /** "You" or the asker's first name. */
  who: string;
  canClose: boolean;
  names: Record<string, string>;
  /** Hold and double-tap gestures (reactions), on the question only, so taps on answers stay votes. */
  headProps: HTMLAttributes<HTMLDivElement>;
  onVote: (option: number) => void;
  onClose: () => void;
}) {
  const [showVoters, setShowVoters] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const closed = !!poll?.closed_at;
  const t = poll ? tally(poll, votes, meId) : null;
  const voted = !!t?.mine.length;
  // Results show once you've voted or the poll is closed, so early votes don't sway the rest.
  const reveal = voted || closed;
  const hint = closed ? 'Closed' : poll?.multi ? 'Pick any' : 'Pick one';

  return (
    <div className="card poll-card stack tight">
      <div className="poll-head reactable" {...headProps}>
        <div className="eyebrow teal">
          📊 Poll · {who} · {hint}
        </div>
        <p className="poll-q">{question}</p>
      </div>
      {!poll || !t ? (
        <p className="small muted">Loading…</p>
      ) : (
        <div className="poll-opts" role="group" aria-label={question}>
          {poll.options.map((o, i) => {
            const picked = t.mine.includes(i);
            const label = reveal ? `${o}, ${t.counts[i]} ${t.counts[i] === 1 ? 'vote' : 'votes'}` : o;
            return (
              <div key={i} className="stack tight">
                <button
                  type="button"
                  className={`poll-opt ${picked ? 'picked' : ''}`}
                  aria-pressed={picked}
                  aria-label={label}
                  disabled={closed}
                  onClick={() => onVote(i)}
                >
                  {reveal && <span className="poll-fill" style={{ width: `${t.pct[i]}%` }} aria-hidden />}
                  <span className="poll-mark" aria-hidden>
                    {picked && <Icon name="check" size={14} stroke={3} />}
                  </span>
                  <span className="poll-text">{o}</span>
                  {reveal && <span className="poll-n">{t.pct[i]}%</span>}
                </button>
                {showVoters && reveal && t.voters[i].length > 0 && (
                  <p className="small muted poll-who">{t.voters[i].map((id) => (id === meId ? 'You' : firstName(names[id] ?? 'Member'))).join(', ')}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {t && (
        <div className="row poll-foot">
          <span className="small muted grow">
            {t.people} {t.people === 1 ? 'person' : 'people'} voted{!reveal && t.people > 0 ? ' · vote to see results' : ''}
          </span>
          {reveal && t.people > 0 && (
            <button type="button" className="poll-link" aria-expanded={showVoters} onClick={() => setShowVoters((s) => !s)}>
              {showVoters ? 'Hide votes' : 'See votes'}
            </button>
          )}
          {canClose && !closed && (
            <button
              type="button"
              className="poll-link"
              onClick={() => {
                if (!confirmEnd) return setConfirmEnd(true);
                setConfirmEnd(false);
                onClose();
              }}
              onBlur={() => setConfirmEnd(false)}
            >
              {confirmEnd ? 'Tap again to end' : 'End poll'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** The new-poll form, as a sheet from the bottom. */
export function NewPollSheet({
  onCreate,
  onCancel,
}: {
  /** Resolves to an error message, or null once the poll is posted. */
  onCreate: (question: string, options: string[], multi: boolean) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multi, setMulti] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const first = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    first.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('keydown', key);
      if (back?.isConnected) back.focus();
    };
  }, [onCancel]);

  // After "Add answer", put the cursor in the new box.
  useEffect(() => {
    if (!focusLast.current) return;
    focusLast.current = false;
    const boxes = list.current?.querySelectorAll('input');
    boxes?.[boxes.length - 1]?.focus();
  }, [options.length]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const checked = checkPoll(question, options);
    if ('error' in checked) return setError(checked.error);
    setSaving(true);
    setError('');
    const err = await onCreate(checked.question, checked.options, multi);
    setSaving(false);
    if (err) setError(err);
  }

  return (
    <div
      className="survey-sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <form className="survey-card stack" role="dialog" aria-modal="true" aria-labelledby="poll-title" onSubmit={submit}>
        <h2 id="poll-title">New poll</h2>
        <label className="field">
          Question
          <input ref={first} type="text" value={question} maxLength={POLL_QUESTION_MAX} placeholder="Brunch after class Saturday?" onChange={(e) => setQuestion(e.target.value)} />
        </label>
        <div className="stack tight" ref={list}>
          <div className="field-label" id="poll-answers">
            Answers
          </div>
          {options.map((o, i) => (
            <div key={i} className="row" style={{ gap: 8 }}>
              <input
                type="text"
                aria-label={`Answer ${i + 1}`}
                value={o}
                maxLength={POLL_OPTION_MAX}
                placeholder={`Answer ${i + 1}`}
                onChange={(e) => setOptions((l) => l.map((x, j) => (j === i ? e.target.value : x)))}
              />
              {options.length > 2 && (
                <button type="button" className="btn ghost small" aria-label={`Remove answer ${i + 1}`} onClick={() => setOptions((l) => l.filter((_, j) => j !== i))}>
                  ✕
                </button>
              )}
            </div>
          ))}
          {options.length < POLL_MAX_OPTIONS && (
            <button
              type="button"
              className="btn ghost small"
              style={{ justifySelf: 'start' }}
              onClick={() => {
                focusLast.current = true;
                setOptions((l) => [...l, '']);
              }}
            >
              <Icon name="plus" size={16} /> Add answer
            </button>
          )}
        </div>
        <label className="row poll-multi">
          <input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} />
          Let people pick more than one
        </label>
        {error && (
          <p className="small" role="alert">
            {error}
          </p>
        )}
        <div className="row" style={{ gap: 8 }}>
          <button type="submit" className="btn primary grow" disabled={saving}>
            {saving ? 'Posting…' : 'Post poll'}
          </button>
          <button type="button" className="btn ghost" disabled={saving} onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
