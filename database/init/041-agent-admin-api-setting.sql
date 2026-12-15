INSERT INTO public.config_setting (key, description, group_key, sort_order)
VALUES ('AGENT_ADMIN_API_ENABLED', 'Enable the administration API.', 'agent-api', 40)
ON CONFLICT (key) DO UPDATE SET
    description = EXCLUDED.description,
    group_key = EXCLUDED.group_key,
    sort_order = EXCLUDED.sort_order;

DELETE FROM public.global_config WHERE key = 'AGENT_ADMIN_API_ENABLED';

ALTER TABLE public.global_config ADD CONSTRAINT global_config_admin_api_check
CHECK (key <> 'AGENT_ADMIN_API_ENABLED');
