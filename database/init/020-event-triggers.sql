BEGIN;

CREATE TABLE event_trigger
(
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_uuid UUID NOT NULL REFERENCES agent(uuid) ON DELETE CASCADE,
    source_stream_uuid UUID NOT NULL,
    watched_stream_uuid UUID NOT NULL,
    event_type TEXT NOT NULL CHECK (event_type ~ '^input_[a-z0-9_]+$'),
    filters JSONB NOT NULL CHECK (jsonb_typeof(filters) = 'object'),
    description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 1000),
    wake_up BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY (agent_uuid, source_stream_uuid) REFERENCES stream(agent_uuid, uuid) ON DELETE CASCADE,
    FOREIGN KEY (agent_uuid, watched_stream_uuid) REFERENCES stream(agent_uuid, uuid) ON DELETE CASCADE
);

CREATE INDEX event_trigger_watched_idx ON event_trigger (agent_uuid, watched_stream_uuid, event_type);
CREATE INDEX event_trigger_source_idx ON event_trigger (agent_uuid, source_stream_uuid);

UPDATE database_metadata SET value = '20' WHERE code = 'version_db';

COMMIT;
