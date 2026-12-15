-- Keep each OpenAI-compatible provider's URL and credentials together.
UPDATE public.config_setting AS setting
SET sort_order = sorted.sort_order
FROM (VALUES
    ('SKILL_OPENAI_CHAT_SERVER_URL_LABO', 10),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_LABO', 20),
    ('SKILL_OPENAI_CHAT_SERVER_URL_MISTRAL', 30),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_MISTRAL', 40),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_OPENAI', 50),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_LMSTUDIO', 60),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_MAMMOUTH', 70),
    ('SKILL_OPENAI_CHAT_SERVER_KEY_DEEPSEEK', 80),
    ('SKILL_OPENAI_CHAT_SERVER_URL_RUNPOD', 90)
) AS sorted(key, sort_order)
WHERE setting.key = sorted.key AND setting.group_key = 'openai-chat';
