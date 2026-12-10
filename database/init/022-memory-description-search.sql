BEGIN;

ALTER TABLE public.memory RENAME COLUMN key TO title;
ALTER TABLE public.memory RENAME COLUMN value TO content;

ALTER TABLE public.memory
    ADD COLUMN description TEXT,
    ADD COLUMN description_embedding vector,
    DROP COLUMN key_embedding,
    DROP COLUMN value_embedding;

ALTER TABLE public.memory DISABLE TRIGGER memory_set_updated_at;
UPDATE public.memory SET description = title;
ALTER TABLE public.memory ENABLE TRIGGER memory_set_updated_at;
ALTER TABLE public.memory ALTER COLUMN description SET NOT NULL;

CREATE INDEX memory_search_text_idx ON public.memory USING GIN
(
    (setweight(to_tsvector('simple', title), 'A')
        || setweight(to_tsvector('simple', description), 'B')
        || setweight(to_tsvector('simple', content), 'C'))
);

COMMIT;