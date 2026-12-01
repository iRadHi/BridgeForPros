-- Solutions with images, revealed to a player per SET once they mark it done and choose to see them.
-- After that, the player's answers in that SET are locked.

alter table public.question_solutions add column if not exists image_paths text[] not null default '{}';
alter table public.task_completions  add column if not exists solutions_viewed_at timestamptz;

-- Has the current player opened the solutions of the SET this question belongs to?
create or replace function public.solutions_seen(q uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from task_completions c join questions qq on qq.task_id = c.task_id
                 where qq.id = q and c.player_id = auth.uid() and c.solutions_viewed_at is not null)
$$;

-- Which SETs of a homework have solutions entered (players can't read solutions before revealing).
create or replace function public.tasks_with_solutions(hw uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select distinct q.task_id from question_solutions s join questions q on q.id = s.question_id
  join tasks t on t.id = q.task_id
  where t.homework_id = hw and public.can_see_homework(hw)
    and (s.solution <> '' or cardinality(s.image_paths) > 0)
$$;
revoke execute on function public.tasks_with_solutions(uuid) from public, anon;
grant execute on function public.tasks_with_solutions(uuid) to authenticated;

-- Solutions: staff, graded answers (as before), or the player revealed that SET.
drop policy if exists sol_select on public.question_solutions;
create policy sol_select on public.question_solutions for select using (
  public.can_manage_homework(public.homework_of_question(question_id))
  or public.solutions_seen(question_id)
  or exists (select 1 from public.answers a
             where a.question_id = question_solutions.question_id
               and a.player_id = auth.uid() and a.grade is not null)
);

-- Answers: a player can't write once the SET's solutions are open, and can never set a grade.
drop policy if exists ans_insert on public.answers;
create policy ans_insert on public.answers for insert
  with check (player_id = auth.uid() and grade is null
              and public.can_see_homework(public.homework_of_question(question_id))
              and not public.solutions_seen(question_id));
drop policy if exists ans_update on public.answers;
create policy ans_update on public.answers for update
  using (public.can_manage_homework(public.homework_of_question(question_id))
         or (player_id = auth.uid() and grade is null and not public.solutions_seen(question_id)))
  with check (public.can_manage_homework(public.homework_of_question(question_id))
              or (player_id = auth.uid() and grade is null and not public.solutions_seen(question_id)));

-- Completions: revealing requires done; once revealed the row is frozen (can't untick done).
drop policy if exists tc_insert on public.task_completions;
create policy tc_insert on public.task_completions for insert
  with check (player_id = auth.uid() and public.can_see_homework(public.homework_of_task(task_id))
              and (solutions_viewed_at is null or done));
drop policy if exists tc_update on public.task_completions;
create policy tc_update on public.task_completions for update
  using (player_id = auth.uid() and solutions_viewed_at is null)
  with check (player_id = auth.uid() and (solutions_viewed_at is null or done));
