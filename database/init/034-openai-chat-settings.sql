UPDATE public.config_group SET label = 'Model' WHERE key = 'models';

INSERT INTO public.config_group (key, label, sort_order) VALUES
    ('text-delegation', 'Text delegation', 21),
    ('openai-chat', 'OpenAI Chat', 22);

UPDATE public.config_setting AS setting
SET group_key = 'text-delegation', sort_order = sorted.sort_order
FROM (VALUES
    ('SKILL_TEXT_OPENAI_MODEL', 10),
    ('SKILL_TEXT_OPENAI_URL', 20),
    ('SKILL_TEXT_OPENAI_KEY', 30)
) AS sorted(key, sort_order)
WHERE setting.key = sorted.key;

INSERT INTO public.config_setting (key, description, group_key, sort_order)
SELECT 'SKILL_OPENAI_CHAT_SERVER_' || substr(key, length('OPEAN_AI_CHAT_SERVER_') + 1),
       description, 'openai-chat', sort_order
FROM public.config_setting
WHERE key ~ '^OPEAN_AI_CHAT_SERVER_'
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.config_setting (key, description, group_key, sort_order) VALUES
    ('SKILL_OPENAI_CHAT_SERVER_URL_LABO', 'URL of the Labo model server.', 'openai-chat', 10),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_LABO', 'API key for the Labo model server.', 'openai-chat', 20),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_OPENAI', 'API key for the official OpenAI server.', 'openai-chat', 30),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_LMSTUDIO', 'LM Studio API key.', 'openai-chat', 40),
    ('SKILL_OPENAI_CHAT_SERVER_URL_MISTRAL', 'URL of the Mistral model server.', 'openai-chat', 50),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_MISTRAL', 'Mistral API key.', 'openai-chat', 60),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_MAMMOUTH', 'Mammouth API key.', 'openai-chat', 70),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_DEEPSEEK', 'DeepSeek API key.', 'openai-chat', 80),
    ('SKILL_OPENAI_CHAT_SERVER_URL_RUNPOD', 'URL of the RunPod model server.', 'openai-chat', 90)
ON CONFLICT (key) DO UPDATE SET group_key = EXCLUDED.group_key, sort_order = EXCLUDED.sort_order;

INSERT INTO public.agent_config (agent_uuid, key, value, created_at, inserted_at)
SELECT agent_uuid, 'SKILL_OPENAI_CHAT_SERVER_' || substr(key, length('OPEAN_AI_CHAT_SERVER_') + 1),
       value, created_at, inserted_at
FROM public.agent_config
WHERE key ~ '^OPEAN_AI_CHAT_SERVER_'
ON CONFLICT (agent_uuid, key) DO NOTHING;

DELETE FROM public.global_config WHERE key ~ '^(OPEAN_AI_CHAT_SERVER_|SKILL_OPENAI_CHAT_SERVER_)';
DELETE FROM public.agent_config WHERE key ~ '^OPEAN_AI_CHAT_SERVER_';
DELETE FROM public.config_setting WHERE key ~ '^OPEAN_AI_CHAT_SERVER_';

ALTER TABLE public.global_config
    ADD CONSTRAINT global_config_agent_only_check
    CHECK (key !~ '^(OPEAN_AI_CHAT_SERVER_|SKILL_OPENAI_CHAT_SERVER_)');
