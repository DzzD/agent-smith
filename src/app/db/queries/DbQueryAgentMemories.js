import { DbQueryObject } from '../DbQueryObject.js';
import { AgentMemory } from '../models/AgentMemory.js';

export class DbQueryAgentMemories extends DbQueryObject
{
  constructor(connectionUid = 'default')
  {
    super('agent_smith', connectionUid);

    this._query = `
      WITH compatible_memory AS MATERIALIZED
      (
        SELECT uuid, agent_uuid, stream_uuid, key, value, embedding_model, created_at, updated_at, key_embedding, value_embedding
        FROM memory
        WHERE agent_uuid = $2
          AND embedding_model = $4
          AND (stream_uuid IS NULL OR stream_uuid = $3)
      )
      SELECT
        jsonb_build_object(
          'uuid', compatible_memory.uuid,
          'agent_uuid', compatible_memory.agent_uuid,
          'stream_uuid', compatible_memory.stream_uuid,
          'key', compatible_memory.key,
          'value', compatible_memory.value,
          'embedding_model', compatible_memory.embedding_model,
          'created_at', compatible_memory.created_at,
          'updated_at', compatible_memory.updated_at
        ) AS memory,
        1 - (key_embedding <=> $1::vector) AS key_similarity,
        1 - (value_embedding <=> $1::vector) AS value_similarity,
        GREATEST(1 - (key_embedding <=> $1::vector), (1 - (value_embedding <=> $1::vector)) * 0.85) AS score
      FROM compatible_memory
    `;

    this.addDbObject(AgentMemory, 'memory', 'memory');
  }
}