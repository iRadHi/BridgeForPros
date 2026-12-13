-- A player can report a problem with a question's board (converted from the image) and fix it.
-- Each report is kept, with the board before and after, until the coach checks it.
-- The fix itself replaces questions.board (source 'player'), so all players see the fixed board.

create table if not exists public.board_fixes (
  id          uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  player_id   uuid not null references public.profiles(id) on delete cascade,
  note        text not null default '',
  before      jsonb,
  after       jsonb,            -- null = reported without fixing
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz       -- set when the coach checks the board
);
create index if not exists board_fixes_question on public.board_fixes(question_id);
alter table public.board_fixes enable row level security;
grant select, update on public.board_fixes to authenticated;

-- Staff of the homework see and close reports; a player sees their own.
create policy board_fixes_select on public.board_fixes for select using (
  player_id = auth.uid() or public.can_manage_homework(public.homework_of_question(question_id))
);
create policy board_fixes_update on public.board_fixes for update
  using (public.can_manage_homework(public.homework_of_question(question_id)))
  with check (public.can_manage_homework(public.homework_of_question(question_id)));

-- Report (p_board null) or fix a question's board. Only for someone who can see the homework.
create or replace function public.player_fix_board(p_question uuid, p_board jsonb, p_note text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_see_homework(public.homework_of_question(p_question)) then
    raise exception 'אין גישה לשאלה';
  end if;
  if p_board is not null and (jsonb_typeof(p_board) <> 'object' or jsonb_typeof(p_board->'hands') <> 'object') then
    raise exception 'בורד לא תקין';
  end if;
  insert into board_fixes (question_id, player_id, note, before, after)
  values (p_question, auth.uid(), coalesce(p_note, ''), (select board from questions where id = p_question), p_board);
  if p_board is not null then
    update questions set board = p_board || '{"source":"player"}'::jsonb where id = p_question;
  end if;
end;
$$;
revoke execute on function public.player_fix_board(uuid, jsonb, text) from public, anon;
grant execute on function public.player_fix_board(uuid, jsonb, text) to authenticated;
