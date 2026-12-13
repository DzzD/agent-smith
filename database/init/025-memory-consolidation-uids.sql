BEGIN;

ALTER TABLE public.memory ADD COLUMN consolidated_from UUID[] NOT NULL DEFAULT '{}';
CREATE INDEX memory_consolidated_from_idx ON public.memory USING GIN (consolidated_from);

COMMIT;