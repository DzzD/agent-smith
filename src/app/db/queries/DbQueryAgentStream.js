import { DbQueryObject } from '../DbQueryObject.js';
import { AgentStream } from '../models/AgentStream.js';

export class DbQueryAgentStream extends DbQueryObject
{
  constructor(connectionUid = 'default')
  {
    super('agent_smith', connectionUid);

    this._query = `
      SELECT
        to_jsonb(stream) AS stream,
        agent.uid AS agent_uid,
        channel.uid AS channel_uid,
        stream.uuid AS stream_uuid,
        stream.agent_uuid AS agent_uuid,
        stream.stream_id AS stream_id
      FROM stream
      INNER JOIN agent ON agent.uuid = stream.agent_uuid
      INNER JOIN channel ON channel.uuid = stream.channel_uuid
    `;

    this.addDbObject(AgentStream, 'stream', 'stream');
  }

  static async findByUuids(agentUuid, streamUuids)
  {
    const streams = new Map();
    if (!streamUuids.length) return streams;

    const query = new DbQueryAgentStream();
    try
    {
      await query.search('agent_uuid = $1 AND stream_uuid = ANY($2::uuid[])', [agentUuid, streamUuids]);
      while (await query.next())
      {
        streams.set(query.stream.uuid, { channel: query.getFieldValue('channel_uid'), streamId: query.stream.streamId });
      }
      return streams;
    }
    finally
    {
      query.close();
    }
  }
}