INSERT INTO public.config_setting (key, description, group_key, sort_order) VALUES
    ('AGENT_MEMORY_MODEL_NAME', 'Model used by the memory engine.', 'memory', 100),
    ('AGENT_MEMORY_MODEL_URL', 'URL of the memory engine model provider.', 'memory', 110),
    ('AGENT_MEMORY_MODEL_KEY', 'API key for the memory engine model provider.', 'memory', 120)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.global_config (key) VALUES
    ('AGENT_MEMORY_MODEL_NAME'),
    ('AGENT_MEMORY_MODEL_URL'),
    ('AGENT_MEMORY_MODEL_KEY')
ON CONFLICT (key) DO NOTHING;

UPDATE public.database_metadata SET value = '56' WHERE code = 'version_db';