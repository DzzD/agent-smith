import { DbQueryObject } from '../DbQueryObject.js';
import { AgentEvent } from '../models/AgentEvent.js';

export class DbQueryAgentEventLexicalSearch extends DbQueryObject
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
        ts_rank_cd(search_text.document, search_query.terms) AS score
      FROM event
      INNER JOIN stream ON stream.uuid = event.stream_uuid
      INNER JOIN channel ON channel.uuid = stream.channel_uuid
      CROSS JOIN LATERAL (SELECT websearch_to_tsquery('simple', $1) AS terms) AS search_query
      CROSS JOIN LATERAL (SELECT jsonb_to_tsvector('simple', event.data, '["string", "numeric"]') AS document) AS search_text
      WHERE stream.agent_uuid = $2
        AND search_text.document @@ search_query.terms
    `;

    this.addDbObject(AgentEvent, 'event', 'event');
  }
}
