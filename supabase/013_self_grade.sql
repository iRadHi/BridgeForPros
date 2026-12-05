-- Self-grading: after opening a SET's solutions, the player rates each answer (correct / partial / wrong).
-- The coach's grade, when given, takes precedence in scores (handled in the app).
alter table public.answers add column if not exists self_grade text
  check (self_grade in ('correct', 'partial', 'wrong'));

-- The player's answers are locked after seeing solutions, so self-grading goes through this function:
-- it changes only self_grade, and only for the player's own answer in a SET they revealed.
create or replace function public.set_self_grade(p_question uuid, p_grade text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.solutions_seen(p_question) then
    raise exception 'אפשר לדרג רק אחרי צפייה בפתרונות';
  end if;
  if p_grade is not null and p_grade not in ('correct', 'partial', 'wrong') then
    raise exception 'דירוג לא תקין';
  end if;
  insert into answers (question_id, player_id, answer, self_grade)
  values (p_question, auth.uid(), '', p_grade)
  on conflict (question_id, player_id) do update set self_grade = excluded.self_grade;
end;
$$;
revoke execute on function public.set_self_grade(uuid, text) from public, anon;
grant execute on function public.set_self_grade(uuid, text) to authenticated;
