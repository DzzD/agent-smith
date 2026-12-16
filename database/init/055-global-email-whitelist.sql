INSERT INTO public.global_config (key) VALUES ('SKILL_EMAIL_WHITELIST')
ON CONFLICT (key) DO NOTHING;

UPDATE public.database_metadata SET value = '55' WHERE code = 'version_db';