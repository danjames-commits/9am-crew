-- Migration 036: one personal-best card per lift per day. A second best for the same lift
-- on the same day (two blocks of one lift) updates that day's card, reactions and all,
-- instead of posting another.
CREATE OR REPLACE FUNCTION public.announce_personal_best()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare
  movement_name text;
  card text;
  earlier bigint;
begin
  if new.is_pr and coalesce((select share_prs from public.profiles where id = new.user_id), true) then
    select name into movement_name from public.movements where id = new.movement_id;
    card := movement_name || ' · '
      || case when new.weight = trunc(new.weight) then trunc(new.weight)::int::text else new.weight::text end
      || ' lb'
      || case when new.reps > 1 then ' × ' || new.reps else '' end;
    select m.id into earlier
    from public.messages m join public.lift_logs l on l.id = m.lift_log_id
    where m.kind = 'pr' and m.user_id = new.user_id and l.movement_id = new.movement_id
      and l.logged_on = new.logged_on and l.id <> new.id
    order by m.id desc limit 1;
    if earlier is not null then
      update public.messages set body = card, lift_log_id = new.id where id = earlier;
    else
      insert into public.messages (user_id, body, kind, lift_log_id) values (new.user_id, card, 'pr', new.id);
    end if;
  end if;
  return new;
end;
$function$;
