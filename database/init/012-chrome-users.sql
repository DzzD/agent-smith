CREATE TABLE chrome_user
(
    uuid UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    agent_uuid UUID NOT NULL REFERENCES agent(uuid),
    login TEXT NOT NULL CHECK (login ~ '^[A-Za-z0-9._@-]{1,80}$'),
    token_hash TEXT NOT NULL CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at TIMESTAMPTZ,
    UNIQUE (agent_uuid, login),
    UNIQUE (agent_uuid, uuid)
);

ALTER TABLE stream ADD UNIQUE (agent_uuid, uuid);

CREATE TABLE stream_chrome_user
(
    stream_uuid UUID PRIMARY KEY,
    chrome_user_uuid UUID NOT NULL,
    agent_uuid UUID NOT NULL,
    FOREIGN KEY (agent_uuid, stream_uuid) REFERENCES stream(agent_uuid, uuid) ON DELETE CASCADE,
    FOREIGN KEY (agent_uuid, chrome_user_uuid) REFERENCES chrome_user(agent_uuid, uuid)
);

CREATE INDEX stream_chrome_user_owner_idx ON stream_chrome_user(chrome_user_uuid);
