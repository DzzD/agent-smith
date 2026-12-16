INSERT INTO public.channel (uid, name) VALUES ('email', 'Email') ON CONFLICT (uid) DO NOTHING;

INSERT INTO public.config_group (key, label, display_order) VALUES ('email', 'Skill : Email', 115)
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.config_setting (key, description, group_key, sort_order) VALUES
    ('SKILL_EMAIL_ADDRESS', 'Email address of the agent mailbox.', 'email', 10),
    ('SKILL_EMAIL_IMAP_HOST', 'IMAP server hostname.', 'email', 20),
    ('SKILL_EMAIL_IMAP_PORT', 'IMAP port (default: 993; other ports use STARTTLS).', 'email', 30),
    ('SKILL_EMAIL_SMTP_HOST', 'SMTP server hostname.', 'email', 40),
    ('SKILL_EMAIL_SMTP_PORT', 'SMTP port (default: 465; other ports use STARTTLS).', 'email', 50),
    ('SKILL_EMAIL_USERNAME', 'Username for the email mailbox.', 'email', 60),
    ('SKILL_EMAIL_PASSWORD', 'Password or app password for the email mailbox.', 'email', 70),
    ('SKILL_EMAIL_WHITELIST', 'JSON array of { fullname, email } contacts. Unset allows all senders; [] allows none.', 'email', 80)
ON CONFLICT (key) DO NOTHING;

UPDATE public.database_metadata SET value = '48' WHERE code = 'version_db';