// Runs supabase/schema.sql in a real (in-memory) Postgres and checks the
// security rules and personal-best logic. Usage: npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();

// Minimal stand-in for what Supabase provides.
await db.exec(`
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to authenticated, anon;
  grant usage on schema public to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated, anon;
  alter default privileges in schema public grant all on sequences to authenticated, anon;
  alter default privileges in schema public grant execute on functions to authenticated, anon;
`);

await db.exec(readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-003-claude.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-004-cycles.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-006-animals.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-007-custom-avatars.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-008-coach-notes.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-009-faster-rls.sql', import.meta.url), 'utf8'));
const BENCH_SQL = readFileSync(new URL('../supabase/migration-010-benchmarks.sql', import.meta.url), 'utf8');
await db.exec(BENCH_SQL);
await db.exec(readFileSync(new URL('../supabase/migration-011-benchmark-no-date.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-012-chat-reads.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-013-shouty.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-014-weekly-goal.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-015-privacy.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-017-coach-brief.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-018-pr-art.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-019-equipment.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-020-clock-findings.sql', import.meta.url), 'utf8'));
// 021-023 need pg_net and cron, which PGlite doesn't have.
await db.exec(readFileSync(new URL('../supabase/migration-024-mcp.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-030-workout-surveys.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-034-mcp-today.sql', import.meta.url), 'utf8'));
await db.exec(readFileSync(new URL('../supabase/migration-037-polls.sql', import.meta.url), 'utf8'));

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const C = '00000000-0000-0000-0000-00000000000c';
await db.exec(`
  insert into auth.users (id, email, raw_user_meta_data) values
    ('${A}', 'linda@example.com', '{"display_name":"Linda"}'),
    ('${B}', 'marie@example.com', '{}'),
    ('${C}', 'gord@example.com', '{}');
`);

async function as(user, sql, params) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${user}', false);`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role;`);
  }
}
async function fails(user, sql, label) {
  let threw = false;
  try { await as(user, sql); } catch { threw = true; }
  assert.ok(threw, `expected failure: ${label}`);
}
let passed = 0;
const ok = (label) => { passed++; console.log('  ✓', label); };

// First user is admin, others wait for approval.
let r = await db.query(`select id, display_name, is_admin, approved from public.profiles order by id`);
assert.deepEqual(r.rows.map((x) => [x.display_name, x.is_admin, x.approved]),
  [['Linda', true, true], ['marie', false, false], ['gord', false, false]]);
ok('first sign-up becomes admin; names default from email');

r = await as(B, `select count(*)::int as n from public.profiles`);
assert.equal(r.rows[0].n, 1);
ok('unapproved member sees only themselves');

await fails(B, `insert into public.messages (body) values ('hi')`, 'unapproved chat');
ok('unapproved member cannot post');

await fails(B, `update public.profiles set is_admin = true where id = '${B}'`, 'self-promote');
ok('members cannot make themselves admin');

await fails(B, `select public.admin_set_member('${B}', true, true)`, 'non-admin approve');
await as(A, `select public.admin_set_member('${B}', true, false)`);
await as(A, `select public.admin_set_member('${C}', true, true)`);
r = await db.query(`select display_name, is_admin, approved from public.profiles order by id`);
assert.deepEqual(r.rows.map((x) => [x.is_admin, x.approved]), [[true, true], [false, true], [true, true]]);
ok('admin approves members and appoints another admin');

await fails(A, `select public.admin_set_member('${A}', true, false)`, 'remove own admin');
ok('admins cannot lock themselves out');

await as(B, `update public.profiles set level = 3, display_name = 'Marie' where id = '${B}'`);
r = await db.query(`select level, display_name from public.profiles where id = '${B}'`);
assert.deepEqual([r.rows[0].level, r.rows[0].display_name], [3, 'Marie']);
ok('members set their own name and level');
await as(B, `update public.profiles set animal = 'raccoon' where id = '${B}'`);
await fails(B, `update public.profiles set animal = 'lion' where id = '${B}'`, 'too much energy');
await as(B, `update public.profiles set animal = 'sloth' where id = '${A}'`);
r = await db.query(`select id, animal from public.profiles where id in ('${A}', '${B}') order by id`);
assert.deepEqual(r.rows.map((x) => x.animal), [null, 'raccoon']);
ok('members pick their own spirit animal (mid-energy only)');

const pic = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>`;
await as(B, `insert into public.avatars (user_id, prompt, name, svg) values ('${B}', 'grumpy beaver', 'Grumpy beaver', '${pic}')`);
await as(B, `update public.profiles set animal = 'custom:a1b2' where id = '${B}'`);
await fails(B, `insert into public.avatars (user_id, prompt, name, svg) values ('${A}', 'x', 'x', '${pic}')`, 'draw for someone else');
await fails(B, `update public.avatars set svg = '<svg><script>alert(1)</script></svg>' where user_id = '${B}'`, 'script in svg');
await fails(B, `update public.profiles set animal = 'custom:../../x' where id = '${B}'`, 'bad custom id');
r = await as(C, `select name from public.avatars`);
assert.deepEqual(r.rows.map((x) => x.name), ['Grumpy beaver']);
ok('custom drawn avatars: own only, no scripts, crew can see them');

// Workouts: drafts hidden from members.
await as(A, `insert into public.workouts (class_date, title, parts, status) values ('2026-10-16', 'Friday Grinder', '[]', 'draft')`);
r = await as(B, `select count(*)::int as n from public.workouts`);
assert.equal(r.rows[0].n, 0);
await fails(B, `insert into public.workouts (class_date, title) values ('2026-10-19', 'Mine')`, 'member writes workout');
await as(C, `update public.workouts set status = 'published' where class_date = '2026-10-16'`);
r = await as(B, `select id from public.workouts`);
assert.equal(r.rows.length, 1);
const wid = r.rows[0].id;
ok('only admins write workouts; members see published ones');

await as(B, `insert into public.comments (workout_id, body) values (${wid}, 'Can we row instead?')`);
await as(B, `insert into public.attendance (class_date) values ('2026-10-16')`);
await fails(B, `insert into public.attendance (class_date, user_id) values ('2026-10-16', '${C}')`, 'check in someone else');
r = await as(C, `select count(*)::int as n from public.attendance`);
assert.equal(r.rows[0].n, 1);
ok('comments and check-ins work; cannot check in someone else');

// Personal bests.
const squat = (await db.query(`select id from public.movements where name = 'Back squat'`)).rows[0].id;
const log = (w, reps) => as(B, `insert into public.lift_logs (movement_id, weight, reps) values (${squat}, ${w}, ${reps}) returning is_pr`).then((x) => x.rows[0].is_pr);
assert.equal(await log(135, 5), false, 'first log is baseline');
assert.equal(await log(135, 3), false, 'fewer reps same weight');
assert.equal(await log(140, 3), true, 'heavier');
assert.equal(await log(135, 6), true, 'more reps');
assert.equal(await log(137.5, 1), false, 'beaten by 140x3');
assert.equal((await as(B, `insert into public.lift_logs (movement_id, weight, reps, logged_on) values (${squat}, 300, 1, null) returning is_pr`)).rows[0].is_pr, false);
ok('personal bests detected correctly; old lifts with no date are never announced');

r = await as(C, `select body, kind, lift_log_id from public.messages order by id`);
assert.deepEqual(r.rows.map((x) => x.body), ['Back squat · 140 lb × 3', 'Back squat · 135 lb × 6']);
ok('each personal best is posted to chat');

const prId = r.rows[0].lift_log_id;
await as(C, `insert into public.cheers (lift_log_id) values (${prId})`);
await fails(C, `insert into public.cheers (lift_log_id) values (${prId})`, 'double cheer');
await fails(C, `insert into public.messages (body, kind) values ('fake', 'pr')`, 'fake PR message');
ok('cheers work once per person; nobody can fake a PR post');

await as(A, `update public.program set goals = array['First strict pull-up'], cycle_start = '2026-10-05'`);
await as(B, `update public.program set goals = array['hack']`);
r = await db.query(`select goals from public.program`);
assert.deepEqual(r.rows[0].goals, ['First strict pull-up']);
ok('only admins change the program');

// Friday recap: posts once per week, authorless, approved members only.
r = await as(B, `select public.post_weekly_recap('2026-10-19', 'Great week, crew!') as ok`);
assert.equal(r.rows[0].ok, true);
r = await as(C, `select public.post_weekly_recap('2026-10-19', 'Again?') as ok`);
assert.equal(r.rows[0].ok, false);
await fails(B, `select public.post_weekly_recap('2026-10-21', 'Wednesday?')`, 'recap not on Monday');
r = await as(C, `select user_id, kind, body from public.messages where kind = 'recap'`);
assert.deepEqual(r.rows.map((x) => [x.user_id, x.body]), [[null, 'Great week, crew!']]);
await fails(B, `insert into public.messages (body, kind) values ('fake', 'recap')`, 'fake recap');
ok('weekly recap posts once, from the app, and cannot be faked');

await as(B, `insert into public.ai_requests (kind) values ('scale')`);
await fails(B, `insert into public.ai_requests (kind, user_id) values ('scale', '${C}')`, 'log for someone else');
r = await as(C, `select count(*)::int as n from public.ai_requests`);
assert.equal(r.rows[0].n, 0);
ok('Claude usage log is private to each person');

// Planned cycles: admins only, Mondays only, no overlaps.
const wk = (n) => JSON.stringify(Array.from({ length: n }, () => ({ kind: 'build', label: 'Build', pct: 70, sets: 5, reps: 5 })));
const cyc = (start, n) => `insert into public.cycles (start_date, week_count, name, weeks, days) values ('${start}', ${n}, 'Test', '${wk(n)}', '{}') returning end_date::text`;
r = await as(A, cyc('2026-11-30', 6));
assert.equal(r.rows[0].end_date, '2027-01-11');
await fails(B, cyc('2027-01-11', 4), 'member plans a cycle');
await fails(A, cyc('2026-12-14', 4), 'overlapping cycle');
await fails(A, cyc('2027-01-12', 4), 'cycle not on a Monday');
await fails(A, `insert into public.cycles (start_date, week_count, weeks, days) values ('2027-01-11', 4, '${wk(3)}', '{}')`, 'week count mismatch');
await as(A, cyc('2027-01-11', 4));
r = await as(B, `select count(*)::int as n from public.cycles`);
assert.equal(r.rows[0].n, 2);
await as(B, `delete from public.cycles`);
r = await as(B, `select count(*)::int as n from public.cycles`);
assert.equal(r.rows[0].n, 2);
await as(A, `insert into public.ai_requests (kind) values ('plan')`);
ok('planned cycles: admins only, start on Mondays, never overlap');

await as(A, `insert into public.workouts (class_date, title) values ('2026-11-02', 'Test day')`);
await as(A, `insert into public.workouts (class_date, title) values ('2026-11-04', 'Test day 2')`);
await as(A, `insert into public.workout_coach_notes (class_date, body) values ('2026-11-02', 'Run in two waves')`);
r = await as(C, `select body from public.workout_coach_notes`);
assert.deepEqual(r.rows.map((x) => x.body), ['Run in two waves']);
r = await as(B, `select count(*)::int as n from public.workout_coach_notes`);
assert.equal(r.rows[0].n, 0);
await fails(B, `insert into public.workout_coach_notes (class_date, body) values ('2026-11-04', 'x')`, 'member writes coach notes');
await as(B, `update public.workout_coach_notes set body = 'hacked'`);
r = await db.query(`select body from public.workout_coach_notes`);
assert.equal(r.rows[0].body, 'Run in two waves');
await fails(A, `insert into public.workout_coach_notes (class_date, body) values ('2026-11-03', 'no workout')`, 'notes without a workout');
await fails(A, `insert into public.workout_coach_notes (class_date, body) values ('2026-11-04', '')`, 'empty note');
await as(B, `delete from public.workout_coach_notes`);
r = await db.query(`select body from public.workout_coach_notes where class_date = '2026-11-02'`);
assert.equal(r.rows.length, 1);
await as(A, `delete from public.workouts where class_date = '2026-11-02'`);
r = await db.query(`select count(*)::int as n from public.workout_coach_notes`);
assert.equal(r.rows[0].n, 0);
await as(A, `delete from public.workouts where class_date = '2026-11-04'`);
ok('coach notes: admins only, need a workout, go when the workout goes');

// Benchmarks.
const cindy = (await db.query(`select id from public.benchmarks where name = 'Cindy'`)).rows[0].id;
await as(B, `insert into public.benchmark_results (benchmark_id, rounds, reps, level) values (${cindy}, 12, 7, 2)`);
await fails(B, `insert into public.benchmark_results (benchmark_id, user_id, rounds) values (${cindy}, '${A}', 30)`, 'log for someone else');
await fails(B, `insert into public.benchmark_results (benchmark_id) values (${cindy})`, 'result with no score');
await fails(B, `insert into public.benchmarks (name, score) values ('Murph', 'time')`, 'member adds benchmark');
await as(A, `insert into public.benchmarks (name, score, better) values ('Murph', 'time', 'lower')`);
r = await as(C, `select rounds, reps from public.benchmark_results`);
assert.deepEqual(r.rows.map((x) => [x.rounds, x.reps]), [[12, 7]]);
await as(B, `update public.benchmark_results set note = 'felt good'`);
await as(C, `update public.benchmark_results set rounds = 1`);
r = await db.query(`select rounds, note from public.benchmark_results`);
assert.deepEqual([r.rows[0].rounds, r.rows[0].note], [12, 'felt good'], 'only you can edit your result');
await as(B, `insert into public.benchmark_results (benchmark_id, rounds, done_on) values (${cindy}, 9, null)`); // date not remembered
await as(C, `delete from public.benchmark_results`); // admins can tidy up
r = await db.query(`select count(*)::int as n from public.benchmark_results`);
assert.equal(r.rows[0].n, 0);
// Running the migration again tags a Cycle 1 workout's part and keeps everything else.
await as(A, `insert into public.workouts (class_date, title, parts) values ('2026-11-13', 'Cindy day', '[{"kind":"warmup","title":"Warm-up"},{"kind":"conditioning","title":"Cindy"}]')`);
await db.exec(BENCH_SQL);
r = await db.query(`select parts from public.workouts where class_date = '2026-11-13'`);
assert.equal(r.rows[0].parts[1].benchmark, 'Cindy');
assert.equal(r.rows[0].parts[0].benchmark, undefined);
r = await db.query(`select count(*)::int as n from public.benchmarks where name = 'Murph'`);
assert.equal(r.rows[0].n, 1);
await as(A, `delete from public.workouts where class_date = '2026-11-13'`);
ok('benchmarks: admins keep the list, members log their own, Cycle 1 parts get tagged');

r = await as(B, `select public.mark_chat_read() as before`);
assert.equal(r.rows[0].before, null, 'first open has no earlier read');
r = await as(B, `select public.chat_unread() as u`);
assert.equal(r.rows[0].u, false);
await as(A, `insert into public.messages (body) values ('Morning crew')`);
r = await as(B, `select public.chat_unread() as u`);
assert.equal(r.rows[0].u, true, 'someone else posted');
await as(A, `select public.mark_chat_read()`);
await as(A, `insert into public.messages (body) values ('See you at 9')`);
r = await as(A, `select public.chat_unread() as u`);
assert.equal(r.rows[0].u, false, 'your own posts never light the dot');
r = await as(B, `select public.mark_chat_read() as before`);
assert.ok(r.rows[0].before, 'returns when you last read');
r = await as(B, `select public.chat_unread() as u`);
assert.equal(r.rows[0].u, false);
r = await as(B, `select user_id from public.chat_reads`);
assert.deepEqual(r.rows.map((x) => x.user_id), [B], 'you only see your own read marker');
await fails(B, `update public.chat_reads set read_at = now() where user_id = '${A}'`, 'touch someone else’s marker');
ok('chat: a dot when others post since you last looked');

await fails(B, `update public.profiles set shouty = true where id = '${B}'`, 'set shouty on yourself');
await db.exec(`update public.profiles set shouty = true where id = '${B}'`);
r = await as(B, `insert into public.messages (body) values ('see you at 9am, bring chalk') returning body`);
assert.equal(r.rows[0].body, 'SEE YOU AT 9AM, BRING CHALK 🤘');
r = await as(B, `insert into public.messages (body) values ('already rocking 🤘') returning body`);
assert.equal(r.rows[0].body, 'ALREADY ROCKING 🤘');
r = await as(A, `insert into public.messages (body) values ('quiet please') returning body`);
assert.equal(r.rows[0].body, 'quiet please', 'everyone else posts as typed');
await db.exec(`update public.profiles set shouty = false where id = '${B}'`);
ok('chat: shouty members post IN CAPS 🤘');

await as(B, `update public.profiles set weekly_goal = 3 where id = '${B}'`);
await as(B, `update public.profiles set weekly_goal = 5 where id = '${A}'`); // not yours: no effect
r = await db.query(`select id, weekly_goal from public.profiles where id in ('${A}', '${B}') order by id`);
assert.deepEqual(r.rows.map((x) => x.weekly_goal), [1, 3]);
await fails(B, `update public.profiles set weekly_goal = 6 where id = '${B}'`, 'goal over 5');
ok('weekly goal: starts at 1, you set your own, 1 to 5');

// Opting out of sharing personal bests: the lift still counts as a best, nothing is posted.
await as(B, `update public.profiles set share_prs = false, show_in_showups = false where id = '${B}'`);
r = await db.query(`select share_prs, show_in_showups from public.profiles where id = '${B}'`);
assert.deepEqual([r.rows[0].share_prs, r.rows[0].show_in_showups], [false, false]);
const before = (await db.query(`select count(*)::int as n from public.messages where kind = 'pr'`)).rows[0].n;
assert.equal(await log(185, 3), true, 'still a personal best');
r = await db.query(`select count(*)::int as n from public.messages where kind = 'pr'`);
assert.equal(r.rows[0].n, before, 'but not posted');
await as(B, `update public.profiles set share_prs = true where id = '${B}'`);
assert.equal(await log(190, 3), true);
r = await db.query(`select count(*)::int as n from public.messages where kind = 'pr'`);
assert.equal(r.rows[0].n, before + 1, 'posted again once shared');
ok('privacy: opt out of sharing personal bests and of Show-ups');

await as(A, `update public.program set coach_brief = 'Be kind.', coach_brief_by = '${A}', coach_brief_at = now() where id = 1`);
await as(B, `update public.program set coach_brief = 'Burpees forever.' where id = 1`); // members can't edit it
r = await as(B, `select coach_brief from public.program`);
assert.equal(r.rows[0].coach_brief, 'Be kind.', 'members read it (Claude uses it for their questions), only admins change it');
ok('coach brief: admins edit, members read');

const art = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="9"/></svg>';
await as(B, `insert into public.pr_art (movement_id, user_id, animal, status, svg) values (${squat}, '${B}', 'otter', 'ready', '${art}')`);
await fails(B, `insert into public.pr_art (movement_id, user_id, status) values (${squat}, '${A}', 'drawing')`, 'draw art for someone else');
await fails(B, `insert into public.pr_art (movement_id, user_id, status, svg) values (${squat + 1}, '${B}', 'ready', '<svg><script/></svg>')`, 'art with a script');
await as(A, `update public.pr_art set status = 'drawing' where user_id = '${B}'`); // admins can redraw anyone's
r = await as(C, `select status from public.pr_art`);
assert.deepEqual(r.rows.map((x) => x.status), ['drawing']);
await as(B, `insert into public.ai_requests (user_id, kind) values ('${B}', 'prart')`);
ok('personal-best drawings: your own, admins can redraw, scripts refused');

await as(A, `select public.admin_remove_member('${C}')`);
r = await db.query(`select count(*)::int as n from public.profiles`);
assert.equal(r.rows[0].n, 2);
ok('admin can remove a member');

// MCP change sets: Grok's previews, pushed and undone all-or-nothing.
async function failsWith(user, sql, re) {
  let msg = null;
  try { await as(user, sql); } catch (e) { msg = e.message; }
  assert.ok(msg !== null, `expected failure matching ${re}`);
  assert.match(msg, re);
}
const noSeen = { days: {}, notes: {}, cycles: {} };
const mkSet = async (ops, seen = noSeen) =>
  (await as(A, `insert into public.mcp_change_sets (summary, ops, seen) values ('test', $1, $2) returning id`, [JSON.stringify(ops), JSON.stringify(seen)])).rows[0].id;
const dayRow = (title) => ({ title, focus: 'Legs', why: 'Because', parts: [], status: 'draft' });
const putDay = (date, title, extra = {}) => ({ op: 'put_day', date, row: dayRow(title), ...extra });
// A stamp formatted the way PostgREST sends it (ISO 8601 with offset), not Postgres's text form.
const stampOf = async (table, where) => (await db.query(`select to_jsonb(updated_at) #>> '{}' as s from public.${table} where ${where}`)).rows[0].s;
const dayExists = async (d) => (await db.query(`select count(*)::int as n from public.workouts where class_date = '${d}'`)).rows[0].n === 1;
const noteOf = async (d) => (await db.query(`select body from public.workout_coach_notes where class_date = '${d}'`)).rows[0]?.body ?? null;
const statusOf = async (id) => (await db.query(`select status from public.mcp_change_sets where id = ${id}`)).rows[0].status;

let set = await mkSet([putDay('2099-01-05', 'Nope')]);
r = await as(B, `select count(*)::int as n from public.mcp_change_sets`);
assert.equal(r.rows[0].n, 0);
await fails(B, `select public.mcp_push(${set})`, 'member pushes');
await fails(B, `select public.mcp_undo()`, 'member undoes');
assert.equal(await dayExists('2099-01-05'), false);
ok('mcp: member cannot see or call');

set = await mkSet([putDay('2099-01-06', 'Tuesday', { notes: 'Bring bands' }), putDay('2099-01-07', 'Wednesday')]);
r = await as(A, `select public.mcp_push(${set}) as res`);
assert.deepEqual(r.rows[0].res, { ok: true, set_id: set, days: ['2099-01-06', '2099-01-07'], cycles: [] });
assert.equal(await dayExists('2099-01-06'), true);
assert.equal(await dayExists('2099-01-07'), true);
assert.equal(await noteOf('2099-01-06'), 'Bring bands');
assert.equal(await statusOf(set), 'pushed');
ok('mcp: push applies all ops');

await failsWith(A, `select public.mcp_push(${set})`, /already pushed/);
await as(A, `select public.mcp_undo(${set})`);
await failsWith(A, `select public.mcp_undo(${set})`, /already undone/);
assert.equal(await statusOf(set), 'undone');
ok('mcp: double push / double undo refused');

assert.equal(await dayExists('2099-01-06'), false);
assert.equal(await noteOf('2099-01-06'), null);
assert.equal(await dayExists('2099-01-07'), false);
ok('mcp: create day with notes, then undo');

await as(A, cyc('2099-03-02', 4));
set = await mkSet([putDay('2099-01-12', 'Monday'), { op: 'create_cycle', row: { start_date: '2099-03-09', week_count: 3, name: 'Clash', why: '', brief: '', goals: [], weeks: JSON.parse(wk(3)), days: {} } }]);
await failsWith(A, `select public.mcp_push(${set})`, /those dates overlap another cycle/);
assert.equal(await dayExists('2099-01-12'), false);
assert.equal(await statusOf(set), 'preview');
ok('mcp: all or nothing');

await as(A, `insert into public.workouts (class_date, title) values ('2099-01-08', 'Thursday')`);
set = await mkSet([putDay('2099-01-08', 'Grok Thursday')], { days: { '2099-01-08': await stampOf('workouts', `class_date = '2099-01-08'`) }, notes: {}, cycles: {} });
await as(A, `update public.workouts set title = 'Hand edit', updated_at = now() where class_date = '2099-01-08'`);
await failsWith(A, `select public.mcp_push(${set})`, /changed since preview: 2099-01-08/);
r = await db.query(`select title from public.workouts where class_date = '2099-01-08'`);
assert.equal(r.rows[0].title, 'Hand edit');
ok('mcp: stale preview refused');

set = await mkSet([putDay('2020-01-06', 'Long ago')]);
await failsWith(A, `select public.mcp_push(${set})`, /2020-01-06 is no longer in the future/);
ok('mcp: push refuses a day that is no longer future');

await as(A, `insert into public.workouts (class_date, title, equipment_add) values ('2099-01-09', 'Original', '{Rower}')`);
const origStamp = await stampOf('workouts', `class_date = '2099-01-09'`);
set = await mkSet([putDay('2099-01-09', 'Edited')], { days: { '2099-01-09': origStamp }, notes: {}, cycles: {} });
await as(A, `select public.mcp_push(${set})`);
r = await db.query(`select title, equipment_add from public.workouts where class_date = '2099-01-09'`);
assert.deepEqual([r.rows[0].title, r.rows[0].equipment_add], ['Edited', ['Rower']]);
await as(A, `select public.mcp_undo()`); // no id: the latest push
r = await db.query(`select title, equipment_add, focus from public.workouts where class_date = '2099-01-09'`);
assert.deepEqual([r.rows[0].title, r.rows[0].equipment_add, r.rows[0].focus], ['Original', ['Rower'], '']);
assert.equal(await stampOf('workouts', `class_date = '2099-01-09'`), origStamp);
ok('mcp: undo restores an edited day and keeps other columns');

await as(A, `insert into public.workouts (class_date, title, equipment_add) values ('2099-01-13', 'Gone soon', '{Bike}')`);
await as(A, `insert into public.workout_coach_notes (class_date, body) values ('2099-01-13', 'Keep it')`);
set = await mkSet([{ op: 'delete_day', date: '2099-01-13' }], {
  days: { '2099-01-13': await stampOf('workouts', `class_date = '2099-01-13'`) },
  notes: { '2099-01-13': await stampOf('workout_coach_notes', `class_date = '2099-01-13'`) },
  cycles: {},
});
await as(A, `select public.mcp_push(${set})`);
assert.equal(await dayExists('2099-01-13'), false);
await as(A, `select public.mcp_undo(${set})`);
r = await db.query(`select title, equipment_add from public.workouts where class_date = '2099-01-13'`);
assert.deepEqual([r.rows[0].title, r.rows[0].equipment_add], ['Gone soon', ['Bike']]);
assert.equal(await noteOf('2099-01-13'), 'Keep it');
ok('mcp: undo brings back a deleted day and its notes');

const cid = (await as(A, `insert into public.cycles (start_date, week_count, name, weeks, days) values ('2099-06-01', 4, 'Summer', '${wk(4)}', '{}') returning id`)).rows[0].id;
set = await mkSet([{ op: 'delete_cycle', id: Number(cid) }], { days: {}, notes: {}, cycles: { [cid]: await stampOf('cycles', `id = ${cid}`) } });
r = await as(A, `select public.mcp_push(${set}) as res`);
assert.deepEqual(r.rows[0].res.cycles, [Number(cid)]);
r = await db.query(`select count(*)::int as n from public.cycles where id = ${cid}`);
assert.equal(r.rows[0].n, 0);
await as(A, `select public.mcp_undo(${set})`);
r = await db.query(`select name, start_date::text from public.cycles where id = ${cid}`);
assert.deepEqual([r.rows[0].name, r.rows[0].start_date], ['Summer', '2099-06-01']);
ok('mcp: undo restores a deleted cycle with its id');

await as(A, `insert into public.workouts (class_date, title) values ('2099-01-14', 'Wednesday')`);
set = await mkSet([putDay('2099-01-14', 'Pushed')], { days: { '2099-01-14': await stampOf('workouts', `class_date = '2099-01-14'`) }, notes: {}, cycles: {} });
await as(A, `select public.mcp_push(${set})`);
await as(A, `update public.workouts set title = 'Coach fix', updated_at = now() where class_date = '2099-01-14'`);
await failsWith(A, `select public.mcp_undo(${set})`, /changed since that push: 2099-01-14/);
r = await db.query(`select title from public.workouts where class_date = '2099-01-14'`);
assert.equal(r.rows[0].title, 'Coach fix');
ok('mcp: undo refused after a later edit');

set = await mkSet([putDay('2099-01-15', 'Thursday')]);
await as(A, `select public.mcp_push(${set})`);
await as(A, `insert into public.workout_coach_notes (class_date, body) values ('2099-01-15', 'Added by hand')`);
await failsWith(A, `select public.mcp_undo(${set})`, /changed since that push: notes 2099-01-15/);
assert.equal(await noteOf('2099-01-15'), 'Added by hand');
ok('mcp: undo refused when a note was added after the push');

set = await mkSet([{ ...putDay('2099-01-16', 'Friday'), row: { ...dayRow('Friday'), status: 'published' } }]);
await as(A, `select public.mcp_push(${set})`);
const fri = (await db.query(`select id from public.workouts where class_date = '2099-01-16'`)).rows[0].id;
await as(B, `insert into public.comments (workout_id, body) values (${fri}, 'See you there')`);
await failsWith(A, `select public.mcp_undo(${set})`, /day 2099-01-16 has member comments now/);
assert.equal(await dayExists('2099-01-16'), true);
assert.equal(await statusOf(set), 'pushed');
ok('mcp: undo will not delete a created day that has comments now');

const cycleRow = (start, name) => ({ start_date: start, week_count: 3, name, why: '', brief: '', goals: [], weeks: JSON.parse(wk(3)), days: {} });
set = await mkSet([{ op: 'create_cycle', row: cycleRow('2020-01-06', 'Past') }]);
await failsWith(A, `select public.mcp_push(${set})`, /new cycle must start after today/);
ok('mcp: push refuses a new cycle that starts in the past');

const started = (await db.query(`insert into public.cycles (start_date, week_count, name, weeks, days) values ('2020-01-06', 3, 'Running', '${wk(3)}', '{}') returning id, to_jsonb(updated_at) #>> '{}' as s`)).rows[0];
set = await mkSet([{ op: 'update_cycle', id: Number(started.id), row: cycleRow('2099-09-07', 'Moved') }], { days: {}, notes: {}, cycles: { [started.id]: started.s } });
await failsWith(A, `select public.mcp_push(${set})`, /cycle \d+ has already started/);
set = await mkSet([{ op: 'update_cycle', id: Number(started.id), row: cycleRow('2020-01-06', 'Renamed') }], { days: {}, notes: {}, cycles: { [started.id]: started.s } });
await as(A, `select public.mcp_push(${set})`);
r = await db.query(`select name from public.cycles where id = ${started.id}`);
assert.equal(r.rows[0].name, 'Renamed');
ok('mcp: push edits a running cycle but will not move it');

// Undo a rename of a running cycle: fine, it stays where it is.
await as(A, `select public.mcp_undo(${set})`);
r = await db.query(`select name, start_date::text from public.cycles where id = ${started.id}`);
assert.deepEqual([r.rows[0].name, r.rows[0].start_date], ['Running', '2020-01-06']);
// Undo that would bring back a deleted cycle that has since started: refused.
const gone = (await as(A, `insert into public.cycles (start_date, week_count, name, weeks, days) values ('2099-11-02', 3, 'Gone', '${wk(3)}', '{}') returning id, to_jsonb(updated_at) #>> '{}' as s`)).rows[0];
set = await mkSet([{ op: 'delete_cycle', id: Number(gone.id) }], { days: {}, notes: {}, cycles: { [gone.id]: gone.s } });
await as(A, `select public.mcp_push(${set})`);
await db.query(`update public.mcp_change_sets set before = jsonb_set(before, '{cycles,${gone.id},start_date}', '"2020-03-02"') where id = ${set}`); // time passes
await failsWith(A, `select public.mcp_undo(${set})`, /cycle \d+ has already started/);
r = await db.query(`select count(*)::int as n from public.cycles where id = ${gone.id}`);
assert.equal(r.rows[0].n, 0);
// Undo that would delete a created cycle that has since started: refused.
set = await mkSet([{ op: 'create_cycle', row: cycleRow('2099-09-07', 'Autumn') }]);
r = await as(A, `select public.mcp_push(${set}) as res`);
const autumn = r.rows[0].res.cycles[0];
await db.query(`update public.cycles set start_date = '2020-02-03' where id = ${autumn}`); // time passes; stamp unchanged
await failsWith(A, `select public.mcp_undo(${set})`, /cycle \d+ has already started/);
r = await db.query(`select count(*)::int as n from public.cycles where id = ${autumn}`);
assert.equal(r.rows[0].n, 1);
ok('mcp: undo edits a running cycle back, but never deletes, moves or brings back a started one');

const later = (await db.query(`insert into public.cycles (start_date, week_count, name, weeks, days) values ('2099-12-07', 3, 'Later', '${wk(3)}', '{}') returning id, to_jsonb(updated_at) #>> '{}' as s`)).rows[0];
set = await mkSet([{ op: 'update_cycle', id: Number(later.id), row: cycleRow('2020-03-02', 'Back in time') }], { days: {}, notes: {}, cycles: { [later.id]: later.s } });
await failsWith(A, `select public.mcp_push(${set})`, /cycle \d+ must start after today/);
r = await db.query(`select name, start_date::text from public.cycles where id = ${later.id}`);
assert.deepEqual([r.rows[0].name, r.rows[0].start_date], ['Later', '2099-12-07']);
ok('mcp: push will not move an unstarted cycle to today or earlier');

// Today can change until a member enters something for it.
const today = (await db.query(`select ((now() at time zone 'America/Halifax')::date)::text as d`)).rows[0].d;
// Earlier checks logged lifts and results dated today.
await db.query(`delete from public.lift_logs where logged_on = '${today}'`);
await db.query(`delete from public.benchmark_results where workout_date = '${today}'`);
await as(A, `insert into public.workouts (class_date, title, status) values ('${today}', 'Planned', 'published')`);
const seenToday = async () => ({ ...noSeen, days: { [today]: await stampOf('workouts', `class_date = '${today}'`) } });

await as(B, `insert into public.attendance (class_date) values ('${today}')`);
set = await mkSet([putDay(today, 'Swapped')], await seenToday());
await as(A, `select public.mcp_push(${set})`);
r = await db.query(`select title from public.workouts where class_date = '${today}'`);
assert.equal(r.rows[0].title, 'Swapped');
ok('mcp: push changes today when members have only signed up');

await as(A, `select public.mcp_undo(${set})`);
r = await db.query(`select title from public.workouts where class_date = '${today}'`);
assert.equal(r.rows[0].title, 'Planned');
ok('mcp: undo restores today while nothing is entered');

set = await mkSet([{ op: 'delete_day', date: today }], await seenToday());
await failsWith(A, `select public.mcp_push(${set})`, /today's workout can't be deleted/);
ok('mcp: push will not delete today');

set = await mkSet([putDay(today, 'Pushed first')], await seenToday());
await as(A, `select public.mcp_push(${set})`);
const todayId = (await db.query(`select id from public.workouts where class_date = '${today}'`)).rows[0].id;
await as(B, `insert into public.comments (workout_id, body) values (${todayId}, 'Done!')`);
await failsWith(A, `select public.mcp_undo(${set})`, /members have already entered/);
ok('mcp: undo refuses today once a member has commented');

const blocked = async (label) => {
  const next = await mkSet([putDay(today, 'Too late')], await seenToday());
  await failsWith(A, `select public.mcp_push(${next})`, /members have already entered/);
  ok(`mcp: push refuses today after ${label}`);
};
await blocked('a comment');
await db.query(`delete from public.comments where workout_id = ${todayId}`);

await as(B, `insert into public.workout_surveys (class_date, hard) values ('${today}', 2)`);
await blocked('a survey');
await db.query(`delete from public.workout_surveys where class_date = '${today}'`);

await as(B, `insert into public.lift_logs (movement_id, weight, logged_on) values (1, 100, '${today}')`);
await blocked('a lift log');
await db.query(`delete from public.lift_logs where logged_on = '${today}'`);

await db.query(`insert into public.benchmark_results (benchmark_id, user_id, reps, workout_date)
  values ((select min(id) from public.benchmarks), '${B}', 10, '${today}')`);
await blocked('a benchmark result');
await db.query(`delete from public.benchmark_results where workout_date = '${today}'`);

await as(B, `insert into public.workout_surveys (class_date, skipped) values ('${today}', true)`);
set = await mkSet([putDay(today, 'After a skip')], await seenToday());
await as(A, `select public.mcp_push(${set})`);
ok('mcp: a skipped survey does not lock today');

await as(B, `insert into public.lift_logs (movement_id, weight, logged_on) values (1, 100, '${today}')`);
r = await as(B, `select public.mcp_day_has_entries('${today}') as has`);
assert.equal(r.rows[0].has, false);
r = await as(A, `select public.mcp_day_has_entries('${today}') as has`);
assert.equal(r.rows[0].has, true);
ok('mcp: only admins get an answer about a day');


// Polls (migration 037). A is an admin, B a member.
await fails(B, `insert into public.messages (body, kind) values ('fake', 'poll')`, 'poll without answers');
await fails(B, `select public.create_poll('Brunch?', array['Yes'])`, 'one answer');
await fails(B, `select public.create_poll('Brunch?', array['Yes', ' yes '])`, 'duplicate answers');
await fails(B, `select public.create_poll('  ', array['Yes', 'No'])`, 'blank question');
r = await as(B, `select id, kind, body from public.create_poll('Brunch Saturday?', array[' Yes ', '', 'No', 'Maybe'])`);
const poll = r.rows[0].id;
assert.deepEqual([r.rows[0].kind, r.rows[0].body], ['poll', 'Brunch Saturday?']);
r = await db.query(`select options, multi from public.polls where message_id = ${poll}`);
assert.deepEqual([r.rows[0].options, r.rows[0].multi], [['Yes', 'No', 'Maybe'], false]);
ok('polls: members post a poll; blank answers dropped, bad polls refused');

const myVotes = async (u, id = poll) => (await as(u, `select option_idx from public.poll_votes where message_id = ${id} and user_id = '${u}' order by 1`)).rows.map((x) => x.option_idx);
await as(A, `select public.vote_poll(${poll}, 0)`);
await as(A, `select public.vote_poll(${poll}, 2)`);
assert.deepEqual(await myVotes(A), [2]);
await as(A, `select public.vote_poll(${poll}, 2)`);
assert.deepEqual(await myVotes(A), []);
await fails(A, `select public.vote_poll(${poll}, 3)`, 'no such answer');
await fails(B, `insert into public.poll_votes (message_id, option_idx) values (${poll}, 0)`, 'vote around the rules');
ok('polls: one-answer poll moves or takes back your vote');

r = await as(A, `select id from public.create_poll('Which days?', array['Mon', 'Wed', 'Fri'], true)`);
const multi = r.rows[0].id;
await as(B, `select public.vote_poll(${multi}, 0)`);
await as(B, `select public.vote_poll(${multi}, 2)`);
assert.deepEqual(await myVotes(B, multi), [0, 2]);
ok('polls: multi-answer poll keeps several votes');

await as(A, `select public.vote_poll(${poll}, 1)`);
await fails(B, `select public.close_poll(${multi})`, 'close someone else’s poll');
await as(B, `select public.close_poll(${poll})`);
await fails(A, `select public.vote_poll(${poll}, 0)`, 'vote on a closed poll');
assert.deepEqual(await myVotes(A), [1]);
r = await as(B, `select id from public.create_poll('Admin ends this', array['a', 'b'])`);
await as(A, `select public.close_poll(${r.rows[0].id})`);
r = await db.query(`select closed_at from public.polls where message_id = ${r.rows[0].id}`);
assert.ok(r.rows[0].closed_at);
ok('polls: the asker or an admin ends a poll, then votes stop');

await as(B, `delete from public.messages where id = ${poll}`);
r = await db.query(`select (select count(*)::int from public.polls where message_id = ${poll}) as p, (select count(*)::int from public.poll_votes where message_id = ${poll}) as v`);
assert.deepEqual([r.rows[0].p, r.rows[0].v], [0, 0]);
ok('polls: deleting the message removes the poll and its votes');

console.log(`\nDatabase checks passed: ${passed}`);
