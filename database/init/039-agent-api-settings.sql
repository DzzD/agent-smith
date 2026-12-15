INSERT INTO public.config_group (key, label, sort_order)
VALUES ('agent-api', 'Agent : API', 45)
ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, sort_order = EXCLUDED.sort_order;

INSERT INTO public.config_setting (key, description, group_key, sort_order) VALUES
    ('AGENT_API_HOST', 'Listen address (restart required).', 'agent-api', 10),
    ('AGENT_API_PORT', 'Listen port (restart required).', 'agent-api', 20),
    ('AGENT_API_PUBLIC_URL', 'Public API base URL.', 'agent-api', 30)
ON CONFLICT (key) DO UPDATE SET
    description = EXCLUDED.description,
    group_key = EXCLUDED.group_key,
    sort_order = EXCLUDED.sort_order;

INSERT INTO public.agent_config (agent_uuid, key, value, created_at, inserted_at)
SELECT agent_uuid, replace(key, 'AGENT_HTTP_', 'AGENT_API_'), value, created_at, inserted_at
FROM public.agent_config
WHERE key IN ('AGENT_HTTP_HOST', 'AGENT_HTTP_PORT')
ON CONFLICT (agent_uuid, key) DO NOTHING;

DELETE FROM public.global_config
WHERE key IN ('AGENT_HTTP_HOST', 'AGENT_HTTP_PORT', 'AGENT_API_HOST', 'AGENT_API_PORT', 'AGENT_API_PUBLIC_URL');

DELETE FROM public.agent_config WHERE key IN ('AGENT_HTTP_HOST', 'AGENT_HTTP_PORT');
DELETE FROM public.config_setting WHERE key IN ('AGENT_HTTP_HOST', 'AGENT_HTTP_PORT');

ALTER TABLE public.global_config ADD CONSTRAINT global_config_agent_api_check
CHECK (key NOT IN ('AGENT_HTTP_HOST', 'AGENT_HTTP_PORT', 'AGENT_API_HOST', 'AGENT_API_PORT', 'AGENT_API_PUBLIC_URL'));
