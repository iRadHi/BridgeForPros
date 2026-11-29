-- Sections (tasks) get their own instructions
alter table public.tasks add column if not exists instructions text not null default '';
