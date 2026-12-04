BEGIN;

UPDATE channel SET uid = 'browser_extension', name = 'Browser Extension' WHERE uid = 'chrome';

ALTER TABLE chrome_user RENAME TO browser_extension_user;
ALTER TABLE browser_extension_user RENAME CONSTRAINT chrome_user_pkey TO browser_extension_user_pkey;
ALTER TABLE browser_extension_user RENAME CONSTRAINT chrome_user_agent_uuid_login_key TO browser_extension_user_agent_uuid_login_key;
ALTER TABLE browser_extension_user RENAME CONSTRAINT chrome_user_agent_uuid_uuid_key TO browser_extension_user_agent_uuid_uuid_key;
ALTER TABLE browser_extension_user RENAME CONSTRAINT chrome_user_agent_uuid_fkey TO browser_extension_user_agent_uuid_fkey;
ALTER TABLE browser_extension_user RENAME CONSTRAINT chrome_user_login_check TO browser_extension_user_login_check;
ALTER TABLE browser_extension_user RENAME CONSTRAINT chrome_user_token_hash_check TO browser_extension_user_token_hash_check;
ALTER TABLE browser_extension_user RENAME CONSTRAINT chrome_user_full_name_check TO browser_extension_user_full_name_check;
ALTER TABLE browser_extension_user ADD COLUMN browser TEXT NOT NULL DEFAULT 'unknown'
    CONSTRAINT browser_extension_user_browser_check CHECK (browser ~ '^[a-z][a-z0-9_-]{0,39}$');

ALTER TABLE stream_chrome_user RENAME TO stream_browser_extension_user;
ALTER TABLE stream_browser_extension_user RENAME COLUMN chrome_user_uuid TO browser_extension_user_uuid;
ALTER TABLE stream_browser_extension_user RENAME CONSTRAINT stream_chrome_user_pkey TO stream_browser_extension_user_pkey;
ALTER TABLE stream_browser_extension_user RENAME CONSTRAINT stream_chrome_user_agent_uuid_stream_uuid_fkey TO stream_browser_extension_user_agent_uuid_stream_uuid_fkey;
ALTER TABLE stream_browser_extension_user RENAME CONSTRAINT stream_chrome_user_agent_uuid_chrome_user_uuid_fkey
    TO stream_browser_extension_user_account_fkey;
ALTER INDEX stream_chrome_user_owner_idx RENAME TO stream_browser_extension_user_owner_idx;

UPDATE calendar_schedule
SET reply_to = jsonb_set(reply_to, '{source}', '"browser_extension"'::jsonb)
WHERE reply_to->>'source' = 'chrome';

UPDATE event
SET data = jsonb_set(data, '{channel}', '"browser_extension"'::jsonb)
WHERE data->>'channel' = 'chrome';

UPDATE event
SET data = jsonb_set(data, '{metadata,origin,source}', '"browser_extension"'::jsonb)
WHERE data #>> '{metadata,origin,source}' = 'chrome';

UPDATE database_metadata SET value = '18' WHERE code = 'version_db';

COMMIT;
