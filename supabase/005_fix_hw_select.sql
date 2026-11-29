-- Run once in SQL Editor (already included in schema.sql for new setups).
-- Fix: coaches couldn't create homeworks (INSERT ... RETURNING failed the select policy).
drop policy hw_select on public.homeworks;
create policy hw_select on public.homeworks for select
  using (coach_id = auth.uid() or public.can_see_homework(id));
