ALTER TABLE public.global_config DROP CONSTRAINT global_config_agent_only_check;

ALTER TABLE public.global_config ADD CONSTRAINT global_config_agent_only_check
CHECK (key !~ '^OPEAN_AI_CHAT_SERVER_');

DO $$
DECLARE
    conflicting_keys text;
BEGIN
    SELECT string_agg(conflicting.key, ', ' ORDER BY conflicting.key) INTO conflicting_keys
    FROM (
        SELECT agent.key
        FROM public.agent_config AS agent
        LEFT JOIN public.global_config AS global ON global.key = agent.key
        WHERE agent.key ~ '^SKILL_OPENAI_CHAT_SERVER_URL_'
            AND NULLIF(btrim(global.value #>> '{}'), '') IS NULL
            AND NULLIF(btrim(agent.value #>> '{}'), '') IS NOT NULL
        GROUP BY agent.key
        HAVING count(DISTINCT agent.value) > 1
    ) AS conflicting;

    IF conflicting_keys IS NOT NULL THEN
        RAISE EXCEPTION 'Conflicting agent URLs for %. Keep a single desired URL per setting before retrying.', conflicting_keys;
    END IF;
END;
$$;

WITH agent_urls AS (
    SELECT key, min(value #>> '{}') AS url
    FROM public.agent_config
    WHERE key ~ '^SKILL_OPENAI_CHAT_SERVER_URL_'
        AND NULLIF(btrim(value #>> '{}'), '') IS NOT NULL
    GROUP BY key
), defaults (key, url) AS (
    VALUES
        ('SKILL_OPENAI_CHAT_SERVER_URL_DEEPSEEK', 'https://api.deepseek.com/'),
        ('SKILL_OPENAI_CHAT_SERVER_URL_LOCAL', 'http://127.0.0.1:1234/'),
        ('SKILL_OPENAI_CHAT_SERVER_URL_MAMMOUTH', 'https://api.mammouth.ai/'),
        ('SKILL_OPENAI_CHAT_SERVER_URL_MISTRAL', 'https://api.mistral.ai/'),
        ('SKILL_OPENAI_CHAT_SERVER_URL_OPENAI', 'https://api.openai.com/')
)
INSERT INTO public.global_config (key, value)
SELECT setting.key, to_jsonb(COALESCE(agent_urls.url, defaults.url))
FROM public.config_setting AS setting
LEFT JOIN agent_urls USING (key)
LEFT JOIN defaults USING (key)
WHERE setting.key ~ '^SKILL_OPENAI_CHAT_SERVER_'
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
WHERE global_config.key ~ '^SKILL_OPENAI_CHAT_SERVER_URL_'
    AND NULLIF(btrim(global_config.value #>> '{}'), '') IS NULL
    AND EXCLUDED.value IS NOT NULL;

DROP TRIGGER agent_set_openai_chat_server_urls ON public.agent;
DROP FUNCTION public.set_new_agent_openai_chat_server_urls();
DROP FUNCTION public.seed_local_openai_chat_server_urls(uuid);
DROP FUNCTION public.seed_openai_chat_server_urls(uuid);

DELETE FROM public.agent_config WHERE key ~ '^SKILL_OPENAI_CHAT_SERVER_';

UPDATE public.database_metadata SET value = '54' WHERE code = 'version_db';