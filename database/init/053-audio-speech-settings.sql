INSERT INTO public.config_group (key, label, display_order)
VALUES ('audio-speech', 'Skill : Speech Synthesis', 145)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.config_setting (key, description, group_key, sort_order) VALUES
    ('SKILL_OPENAI_AUDIO_SPEECH_URL', 'URL of the speech synthesis provider.', 'audio-speech', 10),
    ('SKILL_OPENAI_AUDIO_SPEECH_API_KEY', 'API key for the speech synthesis provider.', 'audio-speech', 20),
    ('SKILL_OPENAI_AUDIO_SPEECH_MODEL', 'Model used for speech synthesis.', 'audio-speech', 30),
    ('SKILL_OPENAI_AUDIO_SPEECH_VOICE', 'Default voice used for speech synthesis.', 'audio-speech', 40)
ON CONFLICT (key) DO UPDATE SET group_key = EXCLUDED.group_key, sort_order = EXCLUDED.sort_order;

INSERT INTO public.global_config (key)
SELECT key FROM public.config_setting WHERE group_key = 'audio-speech'
ON CONFLICT (key) DO NOTHING;

UPDATE public.database_metadata SET value = '53' WHERE code = 'version_db';