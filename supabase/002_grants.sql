-- Run once in SQL Editor (already included at the end of schema.sql for new setups)
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
