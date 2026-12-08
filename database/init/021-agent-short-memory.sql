BEGIN;

ALTER TABLE agent ADD COLUMN short_memory JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE database_metadata SET value = '21' WHERE code = 'version_db';

COMMIT;