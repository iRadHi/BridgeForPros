-- When the "homework published" push went out (set by the send-push Edge Function). Sent once per homework.
alter table public.homeworks add column if not exists push_sent_at timestamptz;
