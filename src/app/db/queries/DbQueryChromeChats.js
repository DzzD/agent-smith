import { DbQueryObject } from '../DbQueryObject.js';
import { AgentStream } from '../models/AgentStream.js';
import { AgentStreamChromeUser } from '../models/AgentStreamChromeUser.js';

export class DbQueryChromeChats extends DbQueryObject
{
  constructor(connectionUid = 'default')
  {
    super('agent_smith', connectionUid);
    this._query = `
      SELECT to_jsonb(owner) AS owner, to_jsonb(s) AS stream, s.stream_id, owner.chrome_user_uuid, a.uid AS agent_uid,
        GREATEST(s.updated_at, last_message.created_at) AS updated_at,
        row_number() OVER (PARTITION BY owner.chrome_user_uuid ORDER BY s.created_at, s.uuid) AS chat_number
      FROM stream_chrome_user owner
      JOIN stream s ON s.uuid = owner.stream_uuid
      JOIN agent a ON a.uuid = owner.agent_uuid
      LEFT JOIN LATERAL (
        SELECT created_at FROM event WHERE stream_uuid = s.uuid AND type IN ('input_message', 'output_message')
        ORDER BY sequence DESC LIMIT 1
      ) last_message ON true`;
    this.addDbObject(AgentStream, 'stream', 'stream');
    this.addDbObject(AgentStreamChromeUser, 'owner', 'owner');
  }
}
