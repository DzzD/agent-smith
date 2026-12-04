BEGIN;

ALTER TABLE browser_extension_user RENAME TO agent_account;
ALTER TABLE agent_account RENAME CONSTRAINT browser_extension_user_pkey TO agent_account_pkey;
ALTER TABLE agent_account RENAME CONSTRAINT browser_extension_user_agent_uuid_login_key TO agent_account_agent_uuid_login_key;
ALTER TABLE agent_account RENAME CONSTRAINT browser_extension_user_agent_uuid_uuid_key TO agent_account_agent_uuid_uuid_key;
ALTER TABLE agent_account RENAME CONSTRAINT browser_extension_user_agent_uuid_fkey TO agent_account_agent_uuid_fkey;
ALTER TABLE agent_account RENAME CONSTRAINT browser_extension_user_login_check TO agent_account_login_check;
ALTER TABLE agent_account RENAME CONSTRAINT browser_extension_user_token_hash_check TO agent_account_token_hash_check;
ALTER TABLE agent_account RENAME CONSTRAINT browser_extension_user_full_name_check TO agent_account_full_name_check;
ALTER TABLE agent_account DROP COLUMN browser;

CREATE TABLE agent_account_permission
(
    agent_account_uuid UUID NOT NULL,
    permission TEXT NOT NULL CHECK (permission IN ('browser-extension:use', 'statistics:read')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (agent_account_uuid, permission),
    FOREIGN KEY (agent_account_uuid) REFERENCES agent_account(uuid) ON DELETE CASCADE
);

CREATE INDEX agent_account_permission_permission_idx ON agent_account_permission(permission, agent_account_uuid);

INSERT INTO agent_account_permission (agent_account_uuid, permission)
SELECT uuid, 'browser-extension:use'
FROM agent_account;

ALTER TABLE stream_browser_extension_user RENAME COLUMN browser_extension_user_uuid TO agent_account_uuid;
ALTER TABLE stream_browser_extension_user RENAME CONSTRAINT stream_browser_extension_user_account_fkey TO stream_browser_extension_user_agent_account_fkey;
ALTER INDEX stream_browser_extension_user_owner_idx RENAME TO stream_browser_extension_user_agent_account_idx;

UPDATE database_metadata SET value = '19' WHERE code = 'version_db';

COMMIT;
