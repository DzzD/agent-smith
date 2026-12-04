BEGIN;

CREATE INDEX IF NOT EXISTS event_lexical_search_idx
    ON event USING GIN (jsonb_to_tsvector('simple', data, '["string", "numeric"]'));

COMMIT;
