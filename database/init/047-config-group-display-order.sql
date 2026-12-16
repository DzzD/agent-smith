ALTER TABLE public.config_group RENAME COLUMN sort_order TO display_order;

UPDATE public.database_metadata SET value = '47' WHERE code = 'version_db';