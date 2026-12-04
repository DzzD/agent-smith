import { DbQueryObject } from '../DbQueryObject.js';
import { AgentStream } from '../models/AgentStream.js';
import { AgentStreamBrowserExtensionUser } from '../models/AgentStreamBrowserExtensionUser.js';

export class DbQueryBrowserExtensionChats extends DbQueryObject
{
  constructor(connectionUid = 'default')
  {
    super('agent_smith', connectionUid);
    this._query = `
      SELECT to_jsonb(owner) AS owner, to_jsonb(s) AS stream, s.stream_id, owner.agent_account_uuid, a.uid AS agent_uid,
        u.full_name AS owner_name, u.revoked_at AS owner_revoked_at,
        GREATEST(s.updated_at, last_message.created_at) AS updated_at,
        row_number() OVER (PARTITION BY owner.agent_account_uuid ORDER BY s.created_at, s.uuid) AS chat_number
      FROM stream_browser_extension_user owner
      JOIN stream s ON s.uuid = owner.stream_uuid
      JOIN agent a ON a.uuid = owner.agent_uuid
      JOIN agent_account u ON u.uuid = owner.agent_account_uuid AND u.agent_uuid = owner.agent_uuid
      LEFT JOIN LATERAL (
        SELECT created_at FROM event WHERE stream_uuid = s.uuid AND type IN ('input_message', 'output_message')
        ORDER BY sequence DESC LIMIT 1
      ) last_message ON true`;
    this.addDbObject(AgentStream, 'stream', 'stream');
    this.addDbObject(AgentStreamBrowserExtensionUser, 'owner', 'owner');
  }
}
