ALTER TABLE public.agent_account_permission DROP CONSTRAINT agent_account_permission_permission_check;
ALTER TABLE public.agent_account_permission ADD CONSTRAINT agent_account_permission_permission_check
    CHECK (permission IN ('browser-extension:use', 'statistics:read', 'agent-admin:read', 'agent-admin:write'));

CREATE TABLE public.admin_agent_connection (
    agent_uuid UUID PRIMARY KEY,
    uid TEXT NOT NULL,
    name TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    login TEXT NOT NULL,
    access_token TEXT NOT NULL
);

CREATE TABLE public.admin_agent_order (
    id BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
    agent_uuids UUID[] NOT NULL DEFAULT '{}',
    revision INTEGER NOT NULL DEFAULT 0
);

INSERT INTO public.admin_agent_order (id) VALUES (true);

CREATE TABLE public.agent_admin_avatar (
    agent_uuid UUID PRIMARY KEY REFERENCES public.agent(uuid) ON DELETE CASCADE,
    content_type TEXT NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
    content BYTEA NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 2097152)
);

UPDATE public.database_metadata SET value = '30' WHERE code = 'version_db';
