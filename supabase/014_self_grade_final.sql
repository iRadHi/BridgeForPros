-- A player's self-grade is final: once given, only the coach/admin can change the rating
-- (by grading the answer, which overrides the self-grade in scores).

create or replace function public.set_self_grade(p_question uuid, p_grade text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.solutions_seen(p_question) then
    raise exception 'אפשר לדרג רק אחרי צפייה בפתרונות';
  end if;
  if p_grade is null or p_grade not in ('correct', 'partial', 'wrong') then
    raise exception 'דירוג לא תקין';
  end if;
  if exists (select 1 from answers where question_id = p_question and player_id = auth.uid()
             and self_grade is not null) then
    raise exception 'כבר דירגת את השאלה הזו. רק המאמן יכול לשנות את הדירוג.';
  end if;
  perform set_config('bh.self_grading', 'on', true); -- lets the guard trigger accept this one change
  insert into answers (question_id, player_id, answer, self_grade)
  values (p_question, auth.uid(), '', p_grade)
  on conflict (question_id, player_id) do update set self_grade = excluded.self_grade;
end;
$$;

-- Guard: players can't grade, graded answers are locked, and a player can't touch self_grade
-- except through set_self_grade above.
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
  new.updated_at := now();
  return new;
end $$;

-- A player can't create an answer that already carries a self-grade.
drop policy if exists ans_insert on public.answers;
create policy ans_insert on public.answers for insert
  with check (player_id = auth.uid() and grade is null and self_grade is null
              and public.can_see_homework(public.homework_of_question(question_id))
              and not public.solutions_seen(question_id));
