ALTER TABLE public.agent_account_permission DROP CONSTRAINT agent_account_permission_permission_check;
ALTER TABLE public.agent_account_permission ADD CONSTRAINT agent_account_permission_permission_check
    CHECK (permission IN ('browser-extension:use', 'statistics:read', 'agent-admin:read', 'agent-admin:write', 'computer:use'));