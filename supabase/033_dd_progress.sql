-- DoubleDummy puzzles: each person's progress, rating and note. One row per person and puzzle; everyone sees only their own.
create table if not exists public.dd_progress (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  puzzle_id  text not null check (length(puzzle_id) between 1 and 40),
  tries      int not null default 0 check (tries >= 0),
  seconds    int check (seconds >= 0),
  helped     boolean not null default false,
  rating     smallint check (rating between 0 and 3),
  note       text check (length(note) <= 2000),
  created_at timestamptz not null default now(),
  primary key (user_id, puzzle_id)
);

alter table public.dd_progress enable row level security;
drop policy if exists dd_own on public.dd_progress;
create policy dd_own on public.dd_progress for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke all on public.dd_progress from anon, authenticated;
grant select, insert, update on public.dd_progress to authenticated;
grant all on public.dd_progress to service_role;
