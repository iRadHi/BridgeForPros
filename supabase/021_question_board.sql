-- A question converted to text (from its image by OCR, then checked/fixed by the coach):
-- hands, dealer, vulnerability, auction, contract, lead and the question text. Prepares the "play the board" feature.
-- null = not converted yet. Same row policies as the question itself (players may read it; staff write it).
alter table public.questions add column if not exists board jsonb;
