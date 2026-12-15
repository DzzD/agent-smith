ALTER TABLE public.agent ADD COLUMN display_order INTEGER;
ALTER TABLE public.admin_agent_connection ADD COLUMN display_order INTEGER;

UPDATE public.agent agent
SET display_order = array_position(ordering.agent_uuids, agent.uuid)
FROM public.admin_agent_order ordering
WHERE agent.uuid = ANY(ordering.agent_uuids);

UPDATE public.admin_agent_connection connection
SET display_order = array_position(ordering.agent_uuids, connection.agent_uuid)
FROM public.admin_agent_order ordering
WHERE connection.agent_uuid = ANY(ordering.agent_uuids)
  AND NOT EXISTS (SELECT 1 FROM public.agent agent WHERE agent.uuid = connection.agent_uuid);

DROP TABLE public.admin_agent_order;

UPDATE public.database_metadata SET value = '45' WHERE code = 'version_db';