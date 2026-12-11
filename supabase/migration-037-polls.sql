-- Migration 037: polls in the chat. A poll is a chat message (kind 'poll', body = the question)
-- with its answers in public.polls and one row per vote in public.poll_votes.
-- Members create and vote through the functions below, so the rules (2 to 6 answers, one vote
-- unless the poll allows several, no voting once it's closed) hold no matter what the app sends.

alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('text', 'pr', 'recap', 'milestone', 'poll'));

create table if not exists public.polls (
  message_id bigint primary key references public.messages (id) on delete cascade,
  options text[] not null check (cardinality(options) between 2 and 6),
  multi boolean not null default false,
  closed_at timestamptz
);
alter table public.polls enable row level security;
grant select on public.polls to authenticated;
drop policy if exists "read polls" on public.polls;
create policy "read polls" on public.polls for select to authenticated using ((select public.is_approved()));

create table if not exists public.poll_votes (
  message_id bigint not null references public.polls (message_id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  option_idx smallint not null check (option_idx between 0 and 5),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, option_idx)
);
alter table public.poll_votes enable row level security;
grant select on public.poll_votes to authenticated;
drop policy if exists "read poll votes" on public.poll_votes;
create policy "read poll votes" on public.poll_votes for select to authenticated using ((select public.is_approved()));

-- Start a poll. Returns the new chat message.
create or replace function public.create_poll(p_question text, p_options text[], p_multi boolean default false)
returns public.messages language plpgsql security definer set search_path = public as $$
declare
  q text := btrim(coalesce(p_question, ''));
  opts text[];
  m public.messages;
begin
  if auth.uid() is null or not public.is_approved() then raise exception 'not allowed'; end if;
  select coalesce(array_agg(o order by i), '{}') into opts
    from (select btrim(o) as o, i from unnest(p_options) with ordinality as t(o, i)) s where o <> '';
  if char_length(q) not between 1 and 300 then raise exception 'Ask a question (up to 300 characters).'; end if;
  if cardinality(opts) not between 2 and 6 then raise exception 'A poll needs 2 to 6 answers.'; end if;
  if exists (select 1 from unnest(opts) o where char_length(o) > 80) then raise exception 'Keep each answer under 80 characters.'; end if;
  if (select count(distinct lower(o)) from unnest(opts) o) < cardinality(opts) then raise exception 'Two answers are the same.'; end if;
  insert into public.messages (user_id, body, kind) values (auth.uid(), q, 'poll') returning * into m;
  insert into public.polls (message_id, options, multi) values (m.id, opts, coalesce(p_multi, false));
  return m;
end $$;
revoke all on function public.create_poll(text, text[], boolean) from public, anon;
grant execute on function public.create_poll(text, text[], boolean) to authenticated;

-- Tap an answer. Tapping your own answer again takes the vote back. On a one-answer poll,
-- tapping a different answer moves your vote there.
create or replace function public.vote_poll(p_message bigint, p_option int)
returns void language plpgsql security definer set search_path = public as $$
declare
  p public.polls;
begin
  if auth.uid() is null or not public.is_approved() then raise exception 'not allowed'; end if;
  select * into p from public.polls where message_id = p_message;
  if not found then raise exception 'No such poll.'; end if;
  if p.closed_at is not null then raise exception 'This poll is closed.'; end if;
  if p_option is null or p_option < 0 or p_option >= cardinality(p.options) then raise exception 'No such answer.'; end if;
  if exists (select 1 from public.poll_votes where message_id = p_message and user_id = auth.uid() and option_idx = p_option) then
    delete from public.poll_votes where message_id = p_message and user_id = auth.uid() and option_idx = p_option;
    return;
  end if;
  if not p.multi then
    delete from public.poll_votes where message_id = p_message and user_id = auth.uid();
  end if;
  insert into public.poll_votes (message_id, user_id, option_idx) values (p_message, auth.uid(), p_option);
end $$;
revoke all on function public.vote_poll(bigint, int) from public, anon;
grant execute on function public.vote_poll(bigint, int) to authenticated;

-- End voting. Only whoever asked, or an admin.
create or replace function public.close_poll(p_message bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.messages m where m.id = p_message and m.kind = 'poll'
      and (m.user_id = auth.uid() or public.is_admin())
  ) then raise exception 'not allowed'; end if;
  update public.polls set closed_at = coalesce(closed_at, now()) where message_id = p_message;
end $$;
revoke all on function public.close_poll(bigint) from public, anon;
grant execute on function public.close_poll(bigint) to authenticated;

-- A new poll sends a chat notification, like a message.
create or replace function public.push_on_message()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(new.kind, 'text') in ('text', 'poll') and exists (select 1 from public.push_subscriptions where chat) then
    perform public.push_kick('chat', new.id::text);
  end if;
  return new;
end $$;

-- Live updates: votes come and go, and a poll can close.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'polls') then
      alter publication supabase_realtime add table public.polls;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'poll_votes') then
      alter publication supabase_realtime add table public.poll_votes;
    end if;
  end if;
end $$;
