-- Bidding training ("אימון הכרזות"): a homework section of bidding problems from a file the coach uploads.
-- One question per hand. The player gives one call, which is final, gets its marks, and only then sees
-- the experts' votes and comments. At the end: a ranking of the homework's players.
-- Can be run again.

alter table public.tasks drop constraint if exists tasks_kind_check;
alter table public.tasks add constraint tasks_kind_check check (kind in ('question_set', 'external', 'bidding'));

-- questions.bidding: what the player sees before answering (hand, auction, vulnerability…).
-- question_solutions.bidding: marks per call, panel votes and comments – hidden by that table's RLS.
alter table public.questions          add column if not exists bidding jsonb;
alter table public.question_solutions add column if not exists bidding jsonb;
-- Marks out of 10 for the player's call (answers.answer, e.g. '4C', '3N', 'P').
alter table public.answers            add column if not exists marks int;

-- Guard: as in 019, plus a player can't touch marks except through answer_bidding below.
create or replace function public.guard_answer() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.can_manage_homework(public.homework_of_question(new.question_id)) then
    if new.grade is distinct from old.grade then new.graded_at := now(); end if;
    return new;
  end if;
  -- player
  if old.grade is not null then
    raise exception 'התשובה כבר נבדקה ואי אפשר לערוך אותה';
  end if;
  new.grade := old.grade; new.grade_comment := old.grade_comment; new.graded_at := old.graded_at;
  if coalesce(current_setting('bh.self_grading', true), '') <> 'on' then
    new.self_grade := old.self_grade;
  end if;
  if coalesce(current_setting('bh.revealing', true), '') <> 'on' then
    new.solution_viewed_at := old.solution_viewed_at;
  end if;
  if coalesce(current_setting('bh.bidding', true), '') <> 'on' then
    new.marks := old.marks;
  end if;
  new.updated_at := now();
  return new;
end $$;

drop policy if exists ans_insert on public.answers;
create policy ans_insert on public.answers for insert
  with check (player_id = auth.uid() and grade is null and self_grade is null and solution_viewed_at is null
              and marks is null
              and public.can_see_homework(public.homework_of_question(question_id))
              and not public.solutions_seen(question_id));

-- The player's call: marked on the server and final; opens this question's solution.
-- After the last question the section is marked done.
create or replace function public.answer_bidding(p_question uuid, p_call text) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_task  uuid;
  v_sol   jsonb;
  v_marks int;
begin
  if not coalesce(public.can_see_homework(public.homework_of_question(p_question)), false) then
    raise exception 'אין גישה לשאלה';
  end if;
  select q.task_id, s.bidding into v_task, v_sol
  from questions q join tasks t on t.id = q.task_id left join question_solutions s on s.question_id = q.id
  where q.id = p_question and t.kind = 'bidding';
  if v_sol is null then raise exception 'זו לא שאלת הכרזה'; end if;
  if p_call is null or p_call !~ '^([1-7][CDHSN]|P|X|XX)$' then raise exception 'הכרזה לא תקינה'; end if;
  if public.solutions_seen(p_question) then raise exception 'כבר ענית על השאלה הזו'; end if;

  -- A call the panel didn't list gets 0.
  select coalesce(max((m->>'marks')::int), 0) into v_marks
  from jsonb_array_elements(v_sol->'marks') m where m->>'call' = p_call;

  perform set_config('bh.revealing', 'on', true);
  perform set_config('bh.bidding', 'on', true);
  insert into answers (question_id, player_id, answer, marks, solution_viewed_at)
  values (p_question, auth.uid(), p_call, v_marks, now())
  on conflict (question_id, player_id)
  do update set answer = excluded.answer, marks = excluded.marks, solution_viewed_at = excluded.solution_viewed_at
  where answers.solution_viewed_at is null;
  if not found then raise exception 'כבר ענית על השאלה הזו'; end if;

  if not exists (select 1 from questions q where q.task_id = v_task and not exists (
                   select 1 from answers a where a.question_id = q.id and a.player_id = auth.uid() and a.marks is not null)) then
    insert into task_completions (task_id, player_id, done, done_at) values (v_task, auth.uid(), true, now())
    on conflict (task_id, player_id) do update set done = true, done_at = coalesce(task_completions.done_at, now());
  end if;
  return v_marks;
end;
$$;
revoke execute on function public.answer_bidding(uuid, text) from public, anon;
grant execute on function public.answer_bidding(uuid, text) to authenticated;

-- Everyone's total in a bidding section. For the homework's staff any time; for a player only after
-- answering every question. Only names and totals – never another player's calls.
create or replace function public.bidding_ranking(p_task uuid)
returns table (player_id uuid, name text, answered int, points int)
language plpgsql stable security definer set search_path = public as $$
declare
  hw uuid := public.homework_of_task(p_task);
begin
  if not coalesce(public.can_manage_homework(hw), false) then
    if not coalesce(public.can_see_homework(hw), false) or exists (
      select 1 from questions q where q.task_id = p_task and not exists (
        select 1 from answers a where a.question_id = q.id and a.player_id = auth.uid() and a.marks is not null)) then
      raise exception 'הדירוג נפתח אחרי שעונים על כל השאלות';
    end if;
  end if;
  return query
    select p.id, coalesce(nullif(p.full_name, ''), p.username), count(a.marks)::int, coalesce(sum(a.marks), 0)::int
    from homework_players hp
    join profiles p on p.id = hp.player_id
    left join questions q on q.task_id = p_task
    left join answers a on a.question_id = q.id and a.player_id = p.id
    where hp.homework_id = hw
    group by p.id, p.full_name, p.username
    order by 4 desc, 2;
end;
$$;
revoke execute on function public.bidding_ranking(uuid) from public, anon;
grant execute on function public.bidding_ranking(uuid) to authenticated;
