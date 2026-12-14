BEGIN;

ALTER TABLE file ADD COLUMN scope TEXT NOT NULL DEFAULT 'stream' CHECK (scope IN ('stream', 'global'));

CREATE INDEX file_agent_name_idx ON file(agent_uuid, name);
DROP INDEX IF EXISTS file_global_name_uidx;
CREATE UNIQUE INDEX file_legacy_unscoped_path_uidx ON file(agent_uuid, name) WHERE stream_uuid IS NULL AND scope = 'stream';
CREATE UNIQUE INDEX file_agent_global_path_uidx ON file(agent_uuid, name) WHERE scope = 'global';

CREATE FUNCTION check_file_scope_conflict() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF ROW(NEW.agent_uuid, NEW.stream_uuid, NEW.name, NEW.scope)
            IS NOT DISTINCT FROM ROW(OLD.agent_uuid, OLD.stream_uuid, OLD.name, OLD.scope) THEN
            RETURN NEW;
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.agent_uuid::text || ':' || NEW.name, 0));

    IF EXISTS (
        SELECT 1 FROM file
        WHERE agent_uuid = NEW.agent_uuid AND name = NEW.name AND uuid <> NEW.uuid
                    AND (scope = 'global'
                        OR (NEW.scope = 'global' AND stream_uuid IS NOT NULL)
                        OR stream_uuid = NEW.stream_uuid)
    ) THEN
        RAISE EXCEPTION 'File path conflict: %', NEW.name USING ERRCODE = '23505';
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER file_check_scope_conflict
    BEFORE INSERT OR UPDATE OF agent_uuid, stream_uuid, name, scope ON file
    FOR EACH ROW EXECUTE FUNCTION check_file_scope_conflict();

COMMIT;