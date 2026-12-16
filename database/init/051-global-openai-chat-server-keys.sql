ALTER TABLE public.global_config DROP CONSTRAINT global_config_agent_only_check;

ALTER TABLE public.global_config ADD CONSTRAINT global_config_agent_only_check
CHECK (key ~ '^SKILL_OPENAI_CHAT_SERVER_KEY_' OR key !~ '^(OPEAN_AI_CHAT_SERVER_|SKILL_OPENAI_CHAT_SERVER_)');

INSERT INTO public.global_config (key)
SELECT key
FROM public.config_setting
WHERE key ~ '^SKILL_OPENAI_CHAT_SERVER_KEY_'
ON CONFLICT (key) DO NOTHING;

UPDATE public.database_metadata SET value = '51' WHERE code = 'version_db';