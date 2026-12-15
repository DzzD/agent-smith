ALTER TABLE public.agent_admin_avatar RENAME TO agent_image;
ALTER TABLE public.agent_image ADD COLUMN type TEXT NOT NULL DEFAULT 'avatar' CHECK (type <> '');
ALTER TABLE public.agent_image ALTER COLUMN type DROP DEFAULT;
ALTER TABLE public.agent_image DROP CONSTRAINT agent_admin_avatar_pkey;
ALTER TABLE public.agent_image ADD PRIMARY KEY (agent_uuid, type);
ALTER TABLE public.agent_image RENAME CONSTRAINT agent_admin_avatar_agent_uuid_fkey TO agent_image_agent_uuid_fkey;
ALTER TABLE public.agent_image RENAME CONSTRAINT agent_admin_avatar_content_type_check TO agent_image_content_type_check;
ALTER TABLE public.agent_image RENAME CONSTRAINT agent_admin_avatar_content_check TO agent_image_content_check;

UPDATE public.database_metadata SET value = '42' WHERE code = 'version_db';