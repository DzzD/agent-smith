INSERT INTO public.config_setting (key, description, group_key, sort_order) VALUES
    ('SKILL_OPENAI_CHAT_SERVER_URL_OPENAI', 'URL of the official OpenAI server.', 'openai-chat', 45),
    ('SKILL_OPENAI_CHAT_SERVER_URL_MAMMOUTH', 'URL of the Mammouth model server.', 'openai-chat', 65),
    ('SKILL_OPENAI_CHAT_SERVER_URL_DEEPSEEK', 'URL of the DeepSeek model server.', 'openai-chat', 75)
ON CONFLICT (key) DO NOTHING;

CREATE FUNCTION public.seed_openai_chat_server_urls(target_agent_uuid uuid) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO public.agent_config (agent_uuid, key, value)
    SELECT agent.uuid, defaults.key, to_jsonb(defaults.url)
    FROM public.agent AS agent
    CROSS JOIN (VALUES
        ('SKILL_OPENAI_CHAT_SERVER_URL_MISTRAL', 'https://api.mistral.ai/'),
        ('SKILL_OPENAI_CHAT_SERVER_URL_OPENAI', 'https://api.openai.com/'),
        ('SKILL_OPENAI_CHAT_SERVER_URL_MAMMOUTH', 'https://api.mammouth.ai/'),
        ('SKILL_OPENAI_CHAT_SERVER_URL_DEEPSEEK', 'https://api.deepseek.com/')
    ) AS defaults(key, url)
    WHERE target_agent_uuid IS NULL OR agent.uuid = target_agent_uuid
    ON CONFLICT (agent_uuid, key) DO NOTHING;
$$;

SELECT public.seed_openai_chat_server_urls(NULL);

CREATE FUNCTION public.set_new_agent_openai_chat_server_urls() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM public.seed_openai_chat_server_urls(NEW.uuid);
    RETURN NEW;
END;
$$;

CREATE TRIGGER agent_set_openai_chat_server_urls
AFTER INSERT ON public.agent
FOR EACH ROW EXECUTE FUNCTION public.set_new_agent_openai_chat_server_urls();

UPDATE public.database_metadata SET value = '50' WHERE code = 'version_db';