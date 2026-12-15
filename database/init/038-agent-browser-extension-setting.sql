INSERT INTO public.config_setting (key, description, group_key, sort_order)
VALUES ('AGENT_BROWSER_EXTENSION_ENABLED', 'Enable the browser extension channel.', 'agent', 30)
ON CONFLICT (key) DO UPDATE SET group_key = EXCLUDED.group_key, sort_order = EXCLUDED.sort_order;

INSERT INTO public.global_config (key, value, created_at, inserted_at)
SELECT 'AGENT_BROWSER_EXTENSION_ENABLED', value, created_at, inserted_at
FROM public.global_config
WHERE key = 'SMITH_BROWSER_EXTENSION_ENABLED'
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.agent_config (agent_uuid, key, value, created_at, inserted_at)
SELECT agent_uuid, 'AGENT_BROWSER_EXTENSION_ENABLED', value, created_at, inserted_at
FROM public.agent_config
WHERE key = 'SMITH_BROWSER_EXTENSION_ENABLED'
ON CONFLICT (agent_uuid, key) DO NOTHING;

DELETE FROM public.global_config WHERE key = 'SMITH_BROWSER_EXTENSION_ENABLED';
DELETE FROM public.agent_config WHERE key = 'SMITH_BROWSER_EXTENSION_ENABLED';
DELETE FROM public.config_setting WHERE key = 'SMITH_BROWSER_EXTENSION_ENABLED';

DELETE FROM public.config_group
WHERE key = 'browser' AND NOT EXISTS (SELECT 1 FROM public.config_setting WHERE group_key = 'browser');
