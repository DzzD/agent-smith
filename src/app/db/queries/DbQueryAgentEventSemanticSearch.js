import { DbQueryObject } from '../DbQueryObject.js';
import { AgentEvent } from '../models/AgentEvent.js';

export class DbQueryAgentEventSemanticSearch extends DbQueryObject
{
  constructor(connectionUid = 'default')
  {
    super('agent_smith', connectionUid);

    this._query = `
      SELECT
        jsonb_build_object(
          'uuid', event.uuid,
          'stream_uuid', event.stream_uuid,
          'sequence', event.sequence,
          'data', event.data,
          'active', event.active,
          'created_at', event.created_at,
          'updated_at', event.updated_at,
          'type', event.type,
          'embedding_model', event.embedding_model
        ) AS event,
        channel.uid AS source,
        stream.stream_id AS stream_id,
        event.sequence AS sequence,
        1 - (event.embedding <=> $1::vector) AS score
      FROM event
      INNER JOIN stream ON stream.uuid = event.stream_uuid
      INNER JOIN channel ON channel.uuid = stream.channel_uuid
      WHERE stream.agent_uuid = $2
        AND event.embedding_model = $3
        AND event.embedding IS NOT NULL
    `;

    this.addDbObject(AgentEvent, 'event', 'event');
  }
}
