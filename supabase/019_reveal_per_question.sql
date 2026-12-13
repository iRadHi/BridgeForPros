-- Solution after each question: a SET can reveal solutions one question at a time.
-- The player answers, opens that question's solution, rates themselves, and only then sees the next one.
-- New SETs default to per-question; existing SETs keep the reveal-at-end behaviour.

alter table public.tasks add column if not exists reveal_per_question boolean not null default false;
alter table public.tasks alter column reveal_per_question set default true;

alter table public.answers add column if not exists solution_viewed_at timestamptz;

-- Seen = the player opened the whole SET's solutions, or this question's solution.
create or replace function public.solutions_seen(q uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from task_completions c join questions qq on qq.task_id = c.task_id
                 where qq.id = q and c.player_id = auth.uid() and c.solutions_viewed_at is not null)
      or exists (select 1 from answers a
                 where a.question_id = q and a.player_id = auth.uid() and a.solution_viewed_at is not null)
$$;

-- Open one question's solution (only in a per-question SET). Locks that answer, like the SET reveal.
create or replace function public.reveal_question_solution(p_question uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_homework(public.homework_of_question(p_question)) then
    raise exception 'אין גישה לשאלה';
  end if;
  if not exists (select 1 from questions q join tasks t on t.id = q.task_id
                 where q.id = p_question and t.reveal_per_question) then
    raise exception 'ב-SET הזה הפתרונות נפתחים רק בסיום';
  end if;
  perform set_config('bh.revealing', 'on', true); -- lets the guard trigger accept this one change
  insert into answers (question_id, player_id, answer, solution_viewed_at)
  values (p_question, auth.uid(), '', now())
  on conflict (question_id, player_id)
  do update set solution_viewed_at = coalesce(answers.solution_viewed_at, now());
end;
$$;
revoke execute on function public.reveal_question_solution(uuid) from public, anon;
grant execute on function public.reveal_question_solution(uuid) to authenticated;

-- Guard: as before, plus a player can't touch solution_viewed_at except through the function above.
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
  new.updated_at := now();
  return new;
end $$;

-- A player can't create an answer that is already marked as revealed.
drop policy if exists ans_insert on public.answers;
create policy ans_insert on public.answers for insert
  with check (player_id = auth.uid() and grade is null and self_grade is null and solution_viewed_at is null
              and public.can_see_homework(public.homework_of_question(question_id))
              and not public.solutions_seen(question_id));
