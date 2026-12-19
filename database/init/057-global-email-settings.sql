INSERT INTO public.global_config (key) VALUES
    ('SKILL_EMAIL_ADDRESS'),
    ('SKILL_EMAIL_IMAP_HOST'),
    ('SKILL_EMAIL_IMAP_PORT'),
    ('SKILL_EMAIL_SMTP_HOST'),
    ('SKILL_EMAIL_SMTP_PORT'),
    ('SKILL_EMAIL_USERNAME'),
    ('SKILL_EMAIL_PASSWORD')
ON CONFLICT (key) DO NOTHING;

UPDATE public.database_metadata SET value = '57' WHERE code = 'version_db';