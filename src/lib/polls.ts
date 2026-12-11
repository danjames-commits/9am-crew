/** Polls in the chat (tables polls and poll_votes, migration 037). */
export interface Poll {
  message_id: number;
  options: string[];
  multi: boolean;
  closed_at: string | null;
}
export interface PollVote {
  message_id: number;
  user_id: string;
  option_idx: number;
}

/** Limits. Must match create_poll in migration 037. */
export const POLL_MAX_OPTIONS = 6;
export const POLL_QUESTION_MAX = 300;
export const POLL_OPTION_MAX = 80;

export const sameVote = (a: PollVote, b: PollVote) => a.message_id === b.message_id && a.user_id === b.user_id && a.option_idx === b.option_idx;

export interface Tally {
  /** Votes for each answer, in answer order. */
  counts: number[];
  /** Who voted for each answer, in the order they voted. */
  voters: string[][];
  /** People who voted at all (on a multi-answer poll, one person can be in several answers). */
  people: number;
  /** The answers I picked. */
  mine: number[];
  /** Percent of voters who picked each answer, rounded. */
  pct: number[];
}

/** Count one poll's votes. `votes` may hold other polls' votes; they're ignored. */
export function tally(poll: Pick<Poll, 'message_id' | 'options'>, votes: PollVote[], meId: string): Tally {
  const these = votes.filter((v) => v.message_id === poll.message_id && v.option_idx >= 0 && v.option_idx < poll.options.length);
  const voters = poll.options.map((_, i) => these.filter((v) => v.option_idx === i).map((v) => v.user_id));
  const people = new Set(these.map((v) => v.user_id)).size;
  return {
    counts: voters.map((v) => v.length),
    voters,
    people,
    mine: these.filter((v) => v.user_id === meId).map((v) => v.option_idx).sort((a, b) => a - b),
    pct: voters.map((v) => (people ? Math.round((v.length / people) * 100) : 0)),
  };
}

/**
 * What my votes become after tapping an answer: the same rule as vote_poll in migration 037.
 * Tapping a picked answer takes it back; on a one-answer poll a new pick replaces the old one.
 */
export function afterTap(mine: number[], option: number, multi: boolean): number[] {
  if (mine.includes(option)) return mine.filter((o) => o !== option);
  return multi ? [...mine, option].sort((a, b) => a - b) : [option];
}

/** Clean up what was typed into the new-poll form, or say what's wrong with it. */
export function checkPoll(question: string, options: string[]): { question: string; options: string[] } | { error: string } {
  const q = question.trim();
  const opts = options.map((o) => o.trim()).filter(Boolean);
  if (!q) return { error: 'Ask a question.' };
  if (q.length > POLL_QUESTION_MAX) return { error: `Keep the question under ${POLL_QUESTION_MAX} characters.` };
  if (opts.length < 2) return { error: 'Add at least two answers.' };
  if (opts.length > POLL_MAX_OPTIONS) return { error: `A poll can have up to ${POLL_MAX_OPTIONS} answers.` };
  if (opts.some((o) => o.length > POLL_OPTION_MAX)) return { error: `Keep each answer under ${POLL_OPTION_MAX} characters.` };
  if (new Set(opts.map((o) => o.toLowerCase())).size < opts.length) return { error: 'Two answers are the same.' };
  return { question: q, options: opts };
}

/** The poll embedded by a `polls(options, multi, closed_at, poll_votes(user_id, option_idx))` select. */
export function embeddedPoll(messageId: number, raw: unknown): { poll: Poll; votes: PollVote[] } | null {
  const p = (Array.isArray(raw) ? raw[0] : raw) as
    | { options?: string[]; multi?: boolean; closed_at?: string | null; poll_votes?: { user_id: string; option_idx: number }[] }
    | null
    | undefined;
  if (!p || !Array.isArray(p.options)) return null;
  return {
    poll: { message_id: messageId, options: p.options, multi: !!p.multi, closed_at: p.closed_at ?? null },
    votes: (p.poll_votes ?? []).map((v) => ({ message_id: messageId, user_id: v.user_id, option_idx: v.option_idx })),
  };
}
