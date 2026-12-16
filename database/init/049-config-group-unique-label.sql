ALTER TABLE public.config_group ADD CONSTRAINT config_group_label_unique UNIQUE (label);

UPDATE public.database_metadata SET value = '49' WHERE code = 'version_db';