-- Run once in SQL Editor (already included in schema.sql for new setups).
-- The create-user Edge Function uses service_role, which also needs table access.
grant all on all tables in schema public to service_role;
