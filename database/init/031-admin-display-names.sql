ALTER TABLE public.admin_user ADD COLUMN display_name TEXT NOT NULL DEFAULT '';

UPDATE public.admin_user SET display_name = login;
UPDATE public.database_metadata SET value = '31' WHERE code = 'version_db';
