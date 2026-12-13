-- The solution's diagram as data (usually the full deal), read from the solution image(s).
-- Same Board format as questions.board. null = not converted; hands {} = no diagram found.
-- Visibility follows question_solutions' RLS: a player gets it only once they may see the solution.
alter table public.question_solutions add column if not exists board jsonb;
