-- Daily challenge: a task (not a question set) the player does N times, marking the day of each time.
-- The days offered run from the previous homework's due date to this homework's due date (at least 7 days).

alter table public.tasks add column if not exists target_count int check (target_count > 0);

create table if not exists public.task_days (
  task_id    uuid references public.tasks(id) on delete cascade,
  player_id  uuid references public.profiles(id) on delete cascade,
  day        date not null,
  created_at timestamptz not null default now(),
  primary key (task_id, player_id, day)
);
alter table public.task_days enable row level security;
grant select, insert, delete on public.task_days to authenticated;

-- The day range of a homework: from the same coach's previous published due date to this due date,
-- stretched back to 7 days if shorter. No due date: 7 days from when the homework was created.
create or replace function public.challenge_window(hw uuid)
returns table (start_day date, end_day date)
language sql stable security definer set search_path = public as $$
  with h as (
    select coach_id, id, coalesce(due_date, created_at::date + 6) as end_day
    from homeworks where id = hw and public.can_see_homework(hw)
  ), p as (
    select max(o.due_date) as prev from homeworks o, h
    where o.coach_id = h.coach_id and o.id <> h.id and o.published and o.due_date < h.end_day
  )
  select least(coalesce(p.prev, h.end_day - 6), h.end_day - 6), h.end_day from h, p
$$;
revoke execute on function public.challenge_window(uuid) from public, anon;
grant execute on function public.challenge_window(uuid) to authenticated;

-- Player marks/unmarks own days (in the range, not in the future); staff and the player read them.
drop policy if exists td_select on public.task_days;
create policy td_select on public.task_days for select
  using (player_id = auth.uid() or public.can_manage_homework(public.homework_of_task(task_id)));
drop policy if exists td_insert on public.task_days;
create policy td_insert on public.task_days for insert
  with check (player_id = auth.uid()
              and public.can_see_homework(public.homework_of_task(task_id))
              and exists (select 1 from tasks t where t.id = task_id and t.target_count is not null)
              and day <= (now() at time zone 'Asia/Jerusalem')::date
              and exists (select 1 from public.challenge_window(public.homework_of_task(task_id)) w
                          where day between w.start_day and w.end_day));
drop policy if exists td_delete on public.task_days;
create policy td_delete on public.task_days for delete
  using (player_id = auth.uid());
