CREATE TABLE public.global_config (
    key TEXT PRIMARY KEY,
    description TEXT NOT NULL DEFAULT '',
    value JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    inserted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (key ~ '^[A-Z][A-Z0-9_]{0,127}$')
);

CREATE TABLE public.agent_config (
    agent_uuid UUID NOT NULL REFERENCES public.agent(uuid) ON DELETE CASCADE,
    key TEXT NOT NULL REFERENCES public.global_config(key) ON DELETE CASCADE,
    value JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    inserted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (agent_uuid, key)
);
