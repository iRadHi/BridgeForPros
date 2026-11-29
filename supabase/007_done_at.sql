-- When a player marked a section as done
alter table public.task_completions add column if not exists done_at timestamptz;
