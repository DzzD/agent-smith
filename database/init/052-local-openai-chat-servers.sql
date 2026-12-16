INSERT INTO public.config_setting (key, description, group_key, sort_order) VALUES
    ('SKILL_OPENAI_CHAT_SERVER_URL_LOCAL', 'URL of the local model server.', 'openai-chat', 100),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_LOCAL', 'Local model server API key.', 'openai-chat', 110)
ON CONFLICT (key) DO NOTHING;

DELETE FROM public.agent_config AS legacy USING public.agent_config AS current
WHERE legacy.agent_uuid = current.agent_uuid
    AND legacy.key = 'SKILL_OPENAI_CHAT_SERVER_KEY_LMSTUDIO'
    AND current.key = 'SKILL_OPENAI_CHAT_SERVER_KEY_LOCAL';

UPDATE public.agent_config SET key = 'SKILL_OPENAI_CHAT_SERVER_KEY_LOCAL'
WHERE key = 'SKILL_OPENAI_CHAT_SERVER_KEY_LMSTUDIO';

INSERT INTO public.global_config (key, value)
SELECT 'SKILL_OPENAI_CHAT_SERVER_KEY_LOCAL', COALESCE((
    SELECT value FROM public.global_config WHERE key = 'SKILL_OPENAI_CHAT_SERVER_KEY_LMSTUDIO'
), '"none"'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE global_config.value IS NULL;

DELETE FROM public.global_config WHERE key = 'SKILL_OPENAI_CHAT_SERVER_KEY_LMSTUDIO';
DELETE FROM public.config_setting WHERE key = 'SKILL_OPENAI_CHAT_SERVER_KEY_LMSTUDIO';

CREATE FUNCTION public.seed_local_openai_chat_server_urls(target_agent_uuid uuid) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO public.agent_config (agent_uuid, key, value)
    SELECT agent.uuid, 'SKILL_OPENAI_CHAT_SERVER_URL_LOCAL', to_jsonb('http://127.0.0.1:1234/'::text)
    FROM public.agent AS agent
    WHERE target_agent_uuid IS NULL OR agent.uuid = target_agent_uuid
    ON CONFLICT (agent_uuid, key) DO NOTHING;
$$;

SELECT public.seed_local_openai_chat_server_urls(NULL);

CREATE OR REPLACE FUNCTION public.set_new_agent_openai_chat_server_urls() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM public.seed_openai_chat_server_urls(NEW.uuid);
    PERFORM public.seed_local_openai_chat_server_urls(NEW.uuid);
    RETURN NEW;
END;
$$;

UPDATE public.database_metadata SET value = '52' WHERE code = 'version_db';