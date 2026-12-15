UPDATE public.config_group AS config_group
SET label = labels.label
FROM (VALUES
    ('agent', 'Agent : General'),
    ('models', 'Agent : Model'),
    ('memory', 'Agent : Memory'),
    ('limits', 'Agent : Event and Tool Limits')
) AS labels(key, label)
WHERE config_group.key = labels.key;

INSERT INTO public.config_setting (key, description, group_key, sort_order)
VALUES ('AGENT_NAME', 'Agent name', 'agent', 10)
ON CONFLICT (key) DO UPDATE SET
    description = EXCLUDED.description,
    group_key = EXCLUDED.group_key,
    sort_order = EXCLUDED.sort_order;

INSERT INTO public.global_config (key, value, created_at, inserted_at)
SELECT 'AGENT_NAME', value, created_at, inserted_at
FROM public.global_config
WHERE key = 'SMITH_AGENT_NAME'
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.agent_config (agent_uuid, key, value, created_at, inserted_at)
SELECT agent_uuid, 'AGENT_NAME', value, created_at, inserted_at
FROM public.agent_config
WHERE key = 'SMITH_AGENT_NAME'
ON CONFLICT (agent_uuid, key) DO NOTHING;

DELETE FROM public.global_config WHERE key = 'SMITH_AGENT_NAME';
DELETE FROM public.agent_config WHERE key = 'SMITH_AGENT_NAME';
DELETE FROM public.config_setting WHERE key = 'SMITH_AGENT_NAME';

UPDATE public.config_setting AS setting
SET description = labels.description
FROM (VALUES
    ('AGENT_OPENAI_MODEL', 'Primary model'),
    ('AGENT_OPENAI_URL', 'Primary model URL'),
    ('AGENT_OPENAI_KEY', 'Primary model API key'),
    ('AGENT_OPENAI_MAX_CONTEXT_LENGTH', 'Primary model context length'),
    ('AGENT_OPENAI_STREAM', 'Stream primary model responses'),
    ('AGENT_MEMORY_MAX_RETENTION_MS', 'Short-term memory retention (ms)'),
    ('AGENT_MEMORY_MAX_TOKENS', 'Short-term memory token budget'),
    ('AGENT_MEDIUM_MEMORY_MAX_RETENTION_MS', 'Medium-term memory retention (ms)'),
    ('AGENT_MEDIUM_MEMORY_MAX_TOKENS', 'Medium-term memory token budget'),
    ('AGENT_MEMORY_RECALL_CACHE_MAX_ENTRIES', 'Memory recall cache limit (entries)'),
    ('AGENT_MEMORY_RECALL_MAX_RECENT_MESSAGES', 'Recent messages used for memory recall'),
    ('AGENT_MEMORY_RECALL_MAX_TOKENS', 'Memory recall token budget'),
    ('AGENT_MEMORY_RECALL_MINIMUM_SCORE', 'Minimum memory recall similarity score'),
    ('AGENT_MEMORY_RECALL_RESULT_LIMIT', 'Memory recall result limit')
) AS labels(key, description)
WHERE setting.key = labels.key;
