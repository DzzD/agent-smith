INSERT INTO channel (uid, name) VALUES ('calendar', 'Calendar') ON CONFLICT (uid) DO NOTHING;

CREATE TABLE calendar_schedule
(
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_uuid UUID NOT NULL REFERENCES agent(uuid) ON DELETE CASCADE,
    instructions TEXT NOT NULL,
    reply_to JSONB,
    schedule JSONB NOT NULL,
    next_at TIMESTAMPTZ NOT NULL,
    remaining INTEGER CHECK (remaining > 0),
    running BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX calendar_schedule_due_idx ON calendar_schedule (agent_uuid, next_at);
