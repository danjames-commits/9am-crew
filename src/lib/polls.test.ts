import { describe, expect, it } from 'vitest';
import { afterTap, checkPoll, embeddedPoll, sameVote, tally, type PollVote } from './polls';

const v = (user_id: string, option_idx: number, message_id = 1): PollVote => ({ message_id, user_id, option_idx });
const poll = { message_id: 1, options: ['Sat', 'Sun', 'Neither'] };

describe('tally', () => {
  it('counts votes per answer, ignoring other polls', () => {
    const t = tally(poll, [v('a', 0), v('b', 0), v('c', 1), v('a', 2, 2)], 'a');
    expect(t.counts).toEqual([2, 1, 0]);
    expect(t.voters).toEqual([['a', 'b'], ['c'], []]);
    expect(t.people).toBe(3);
    expect(t.mine).toEqual([0]);
    expect(t.pct).toEqual([67, 33, 0]);
  });
  it('counts people once on a multi-answer poll', () => {
    const t = tally(poll, [v('a', 0), v('a', 1), v('b', 1)], 'z');
    expect(t.people).toBe(2);
    expect(t.pct).toEqual([50, 100, 0]);
    expect(t.mine).toEqual([]);
  });
  it('shows zeros with no votes', () => {
    expect(tally(poll, [], 'a').pct).toEqual([0, 0, 0]);
  });
  it('ignores an answer number the poll does not have', () => {
    expect(tally(poll, [v('a', 7)], 'a').people).toBe(0);
  });
});

describe('afterTap', () => {
  it('one-answer poll: moves the vote, or takes it back', () => {
    expect(afterTap([], 1, false)).toEqual([1]);
    expect(afterTap([1], 2, false)).toEqual([2]);
    expect(afterTap([1], 1, false)).toEqual([]);
  });
  it('multi-answer poll: adds and removes', () => {
    expect(afterTap([2], 0, true)).toEqual([0, 2]);
    expect(afterTap([0, 2], 2, true)).toEqual([0]);
  });
});

describe('checkPoll', () => {
  it('trims and drops blank answers', () => {
    expect(checkPoll('  Brunch? ', [' Yes ', '', 'No', '  '])).toEqual({ question: 'Brunch?', options: ['Yes', 'No'] });
  });
  it('needs a question and two answers', () => {
    expect(checkPoll(' ', ['a', 'b'])).toHaveProperty('error');
    expect(checkPoll('Q', ['a', ''])).toHaveProperty('error');
  });
  it('rejects duplicates, ignoring case', () => {
    expect(checkPoll('Q', ['Yes', 'yes'])).toEqual({ error: 'Two answers are the same.' });
  });
  it('rejects more than six answers', () => {
    expect(checkPoll('Q', ['1', '2', '3', '4', '5', '6', '7'])).toHaveProperty('error');
  });
});

describe('sameVote', () => {
  it('compares poll, person and answer', () => {
    expect(sameVote(v('a', 0), v('a', 0))).toBe(true);
    expect(sameVote(v('a', 0), v('a', 1))).toBe(false);
  });
});

describe('embeddedPoll', () => {
  it('reads an embedded object or a one-item array', () => {
    const raw = { options: ['a', 'b'], multi: true, closed_at: null, poll_votes: [{ user_id: 'x', option_idx: 1 }] };
    const want = { poll: { message_id: 5, options: ['a', 'b'], multi: true, closed_at: null }, votes: [v('x', 1, 5)] };
    expect(embeddedPoll(5, raw)).toEqual(want);
    expect(embeddedPoll(5, [raw])).toEqual(want);
  });
  it('is null for a message with no poll', () => {
    expect(embeddedPoll(5, null)).toBeNull();
    expect(embeddedPoll(5, [])).toBeNull();
  });
});
