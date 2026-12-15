UPDATE public.config_group AS config_group
SET label = labels.label, sort_order = labels.sort_order
FROM (VALUES
    ('services', 'External services', 80),
    ('matrix', 'Skill : Matrix', 100),
    ('webchat', 'Skill : WebChat', 110),
    ('text-delegation', 'Skill : Chat Completion', 120),
    ('openai-chat', 'Skill : OpenAI Chat', 130),
    ('audio', 'Skill : Audio Transcription', 140),
    ('embeddings', 'Skill : Embeddings', 150),
    ('images', 'Skill : Image Generation', 160),
    ('vision', 'Skill : Vision', 170),
    ('ocr', 'Skill : Mistral OCR', 180)
) AS labels(key, label, sort_order)
WHERE config_group.key = labels.key;

INSERT INTO public.config_group (key, label, sort_order) VALUES
    ('brave-search', 'Skill : Brave Search', 190),
    ('kroki', 'Skill : Kroki Diagram', 200),
    ('stirling-pdf', 'Skill : Stirling PDF', 210),
    ('youtube', 'Skill : YouTube', 220);

CREATE TEMP TABLE skill_setting_renames (
    old_key TEXT PRIMARY KEY,
    new_key TEXT NOT NULL
) ON COMMIT DROP;

INSERT INTO skill_setting_renames (old_key, new_key) VALUES
    ('BRAVE_SEARCH_API_KEY', 'SKILL_BRAVE_SEARCH_KEY'),
    ('KROKI_SERVER_URL', 'SKILL_KROKI_URL'),
    ('STIRLING_PDF_SERVER_URL', 'SKILL_STIRLING_PDF_URL'),
    ('SUPADATA_API_KEY', 'SKILL_YOUTUBE_KEY');

INSERT INTO public.config_setting (key, description, group_key, sort_order) VALUES
    ('SKILL_BRAVE_SEARCH_URL', 'Base URL of the Brave Search API.', 'brave-search', 10),
    ('SKILL_BRAVE_SEARCH_KEY', 'Brave Search API key.', 'brave-search', 20),
    ('SKILL_KROKI_URL', 'Kroki server URL.', 'kroki', 10),
    ('SKILL_KROKI_KEY', 'Bearer token for an authenticated Kroki proxy.', 'kroki', 20),
    ('SKILL_STIRLING_PDF_URL', 'Stirling PDF server URL.', 'stirling-pdf', 10),
    ('SKILL_STIRLING_PDF_KEY', 'API key for an authenticated Stirling PDF server.', 'stirling-pdf', 20),
    ('SKILL_YOUTUBE_URL', 'Base URL of the Supadata API for YouTube transcripts.', 'youtube', 10),
    ('SKILL_YOUTUBE_KEY', 'Supadata API key for YouTube transcripts.', 'youtube', 20)
ON CONFLICT (key) DO UPDATE SET group_key = EXCLUDED.group_key, sort_order = EXCLUDED.sort_order;

INSERT INTO public.global_config (key, value, created_at, inserted_at)
SELECT renamed.new_key, config.value, config.created_at, config.inserted_at
FROM public.global_config AS config
JOIN skill_setting_renames AS renamed ON renamed.old_key = config.key
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.agent_config (agent_uuid, key, value, created_at, inserted_at)
SELECT config.agent_uuid, renamed.new_key, config.value, config.created_at, config.inserted_at
FROM public.agent_config AS config
JOIN skill_setting_renames AS renamed ON renamed.old_key = config.key
ON CONFLICT (agent_uuid, key) DO NOTHING;

INSERT INTO public.global_config (key, value) VALUES
    ('SKILL_BRAVE_SEARCH_URL', '"https://api.search.brave.com/res/v1"'::jsonb),
    ('SKILL_KROKI_KEY', NULL),
    ('SKILL_STIRLING_PDF_KEY', NULL),
    ('SKILL_YOUTUBE_URL', '"https://api.supadata.ai/v1"'::jsonb)
ON CONFLICT (key) DO NOTHING;

DELETE FROM public.global_config WHERE key IN (SELECT old_key FROM skill_setting_renames);
DELETE FROM public.agent_config WHERE key IN (SELECT old_key FROM skill_setting_renames);
DELETE FROM public.config_setting WHERE key IN (SELECT old_key FROM skill_setting_renames);
DELETE FROM public.config_group
WHERE key = 'services' AND NOT EXISTS (SELECT 1 FROM public.config_setting WHERE group_key = 'services');
