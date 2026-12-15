CREATE TABLE public.config_group (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    sort_order INTEGER NOT NULL
);

ALTER TABLE public.global_config
    ADD COLUMN group_key TEXT REFERENCES public.config_group(key) ON DELETE SET NULL,
    ADD COLUMN sort_order INTEGER;

INSERT INTO public.config_group (key, label, sort_order) VALUES
    ('agent', 'Agent', 10),
    ('models', 'Models and providers', 20),
    ('memory', 'Memory', 30),
    ('limits', 'Event and tool limits', 40),
    ('matrix', 'Matrix', 50),
    ('webchat', 'WebChat', 60),
    ('browser', 'Browser extension', 70),
    ('audio', 'Audio transcription', 80),
    ('embeddings', 'Embeddings', 90),
    ('images', 'Image generation', 100),
    ('vision', 'Vision', 110),
    ('ocr', 'OCR', 120),
    ('services', 'External services', 130);

WITH groups (group_key, settings) AS (
    VALUES
        ('agent', ARRAY['SMITH_AGENT_NAME', 'AGENT_TIME_ZONE']),
        ('models', ARRAY[
            'AGENT_OPENAI_MODEL',
            'AGENT_OPENAI_URL',
            'AGENT_OPENAI_KEY',
            'AGENT_OPENAI_MAX_CONTEXT_LENGTH',
            'AGENT_OPENAI_STREAM',
            'SKILL_TEXT_OPENAI_MODEL',
            'SKILL_TEXT_OPENAI_URL',
            'SKILL_TEXT_OPENAI_KEY',
            'OPEAN_AI_CHAT_SERVER_URL_LABO',
            'OPEAN_AI_CHAT_SERVER_KEY_LABO',
            'OPEAN_AI_CHAT_SERVER_KEY_LMSTUDIO',
            'OPEAN_AI_CHAT_SERVER_KEY_OPENAI'
        ]),
        ('memory', ARRAY[
            'AGENT_MEMORY_MAX_RETENTION_MS',
            'AGENT_MEMORY_MAX_TOKENS',
            'AGENT_MEDIUM_MEMORY_MAX_RETENTION_MS',
            'AGENT_MEDIUM_MEMORY_MAX_TOKENS',
            'AGENT_MEMORY_RECALL_MAX_RECENT_MESSAGES',
            'AGENT_MEMORY_RECALL_MAX_TOKENS',
            'AGENT_MEMORY_RECALL_RESULT_LIMIT',
            'AGENT_MEMORY_RECALL_MINIMUM_SCORE',
            'AGENT_MEMORY_RECALL_CACHE_MAX_ENTRIES'
        ]),
        ('limits', ARRAY['AGENT_EVENT_MAX_SIZE', 'AGENT_INLINE_TOOL_MAX_SIZE', 'AGENT_READING_TOOL_MAX_SIZE']),
        ('matrix', ARRAY[
            'SKILL_MATRIX_HOMESERVER_URL',
            'SKILL_MATRIX_USERNAME',
            'SKILL_MATRIX_PASSWORD',
            'SKILL_MATRIX_ACCESS_TOKEN',
            'SKILL_MATRIX_DEVICE_ID',
            'SKILL_MATRIX_STORAGE_PATH',
            'SKILL_MATRIX_AUTO_ACCEPT_INVITES'
        ]),
        ('webchat', ARRAY[
            'SKILL_WEBCHAT_UPSTREAM_API_URL',
            'SKILL_WEBCHAT_LOGIN',
            'SKILL_WEBCHAT_PASSWORD',
            'SKILL_WEBCHAT_MAX_BODY_SIZE_BYTES'
        ]),
        ('browser', ARRAY['SMITH_BROWSER_EXTENSION_ENABLED']),
        ('audio', ARRAY['SKILL_AUDIO_OPENAI_MODEL', 'SKILL_AUDIO_OPENAI_URL', 'SKILL_AUDIO_OPENAI_KEY']),
        ('embeddings', ARRAY['SKILL_EMBEDDING_OPENAI_MODEL', 'SKILL_EMBEDDING_OPENAI_URL', 'SKILL_EMBEDDING_OPENAI_KEY']),
        ('images', ARRAY['SKILL_IMAGE_OPENAI_MODEL', 'SKILL_IMAGE_OPENAI_URL', 'SKILL_IMAGE_OPENAI_KEY']),
        ('vision', ARRAY['SKILL_VISION_OPENAI_MODEL', 'SKILL_VISION_OPENAI_URL', 'SKILL_VISION_OPENAI_KEY']),
        ('ocr', ARRAY['SKILL_MISTRAL_OCR_MODEL', 'SKILL_MISTRAL_OCR_URL', 'SKILL_MISTRAL_OCR_KEY']),
        ('services', ARRAY['BRAVE_SEARCH_API_KEY', 'KROKI_SERVER_URL', 'STIRLING_PDF_SERVER_URL', 'SUPADATA_API_KEY'])
)
UPDATE public.global_config AS config
SET group_key = groups.group_key, sort_order = setting.ordinality::integer * 10
FROM groups
CROSS JOIN LATERAL unnest(groups.settings) WITH ORDINALITY AS setting(key, ordinality)
WHERE config.key = setting.key;
