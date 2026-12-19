ALTER TABLE public.agent_account_permission DROP CONSTRAINT agent_account_permission_permission_check;

UPDATE public.agent_account_permission SET permission = 'docker:use' WHERE permission = 'computer:use';

ALTER TABLE public.agent_account_permission ADD CONSTRAINT agent_account_permission_permission_check
    CHECK (permission IN ('browser-extension:use', 'statistics:read', 'agent-admin:read', 'agent-admin:write', 'docker:use'));