UPDATE public.global_config
SET value = '"Europe/Paris"'::jsonb
WHERE key = 'AGENT_TIME_ZONE' AND value IS NULL;
