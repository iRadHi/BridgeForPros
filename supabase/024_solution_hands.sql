-- The play table deals the hands a question hides from the solution's diagram, even before the
-- player may see the solution: the bot then plays the book's layout. Only the hands and the real
-- cards played are returned – never the solution's text or images. The table keeps those hands
-- face down until the solution is opened.
create or replace function public.solution_hands(p_question uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('hands', s.board->'hands', 'played', s.board->'played')
  from question_solutions s
  where s.question_id = p_question
    and s.board is not null
    and public.can_see_homework(public.homework_of_question(p_question))
$$;
revoke execute on function public.solution_hands(uuid) from public, anon;
grant execute on function public.solution_hands(uuid) to authenticated;
