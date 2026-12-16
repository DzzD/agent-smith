import { DbQueryObject } from '../DbQueryObject.js';
import { AgentMemory } from '../models/AgentMemory.js';

export class DbQueryAgentMemories extends DbQueryObject
{
  constructor(connectionUid = 'default', { mode, lightweight, lock = false })
  {
    super('agent_smith', connectionUid);
    this.addDbObject(AgentMemory, 'memory', 'memory');

    if (mode === 'consolidation')
    {
      this._query = `SELECT xmin::text AS memory_version,
        jsonb_build_object('uuid', uuid, 'stream_uuid', stream_uuid, 'title', title, 'description', description,
          'content', content, 'consolidated_from', consolidated_from) AS memory
        FROM memory WHERE agent_uuid = $1 AND uuid = ANY($2::uuid[])
          AND ($3::text[] IS NULL OR xmin::text = ($3::text[])[array_position($2::uuid[], uuid)])
        ORDER BY uuid ${lock ? 'FOR UPDATE' : ''}`;
      return;
    }

    const searchableText = `setweight(to_tsvector('simple', title), 'A')
      || setweight(to_tsvector('simple', description), 'B')
      || setweight(to_tsvector('simple', content), 'C')`;
    const textQuery = `websearch_to_tsquery('simple', ${mode === 'hybrid' ? '$5' : '$1'})`;
    const semantic = `
      WITH compatible_memory AS MATERIALIZED
      (
        SELECT uuid, description_embedding
        FROM memory
        WHERE agent_uuid = $2 AND embedding_model = $3 AND description_embedding IS NOT NULL
      )
      SELECT uuid, 1 - (description_embedding <=> $1::vector) AS score FROM compatible_memory
    `;
    const lexical = `
      SELECT uuid, ts_rank_cd(${searchableText}, ${textQuery}) AS score
      FROM memory WHERE agent_uuid = $2 AND (${searchableText}) @@ ${textQuery}
    `;
    const hybrid = `
      WITH semantic_scores AS (${semantic}),
        semantic_ranked AS
        (
          SELECT uuid, row_number() OVER (ORDER BY score DESC, uuid) AS rank
          FROM semantic_scores WHERE score >= $4
        ),
        lexical_ranked AS
        (
          SELECT uuid, row_number() OVER (ORDER BY score DESC, uuid) AS rank FROM (${lexical}) AS lexical_scores
        )
      SELECT COALESCE(semantic_ranked.uuid, lexical_ranked.uuid) AS uuid,
        COALESCE(1.0 / (60 + semantic_ranked.rank), 0) + COALESCE(1.0 / (60 + lexical_ranked.rank), 0) AS score
      FROM semantic_ranked FULL JOIN lexical_ranked USING (uuid)
    `;
    const ranked = mode === 'hybrid' ? hybrid : mode === 'lexical' ? lexical : semantic;
    this._query = `
      SELECT memory.uuid AS memory_uuid, memory.xmin::text AS memory_version, ranked.score,
        ${lightweight ? "jsonb_build_object('uuid', memory.uuid, 'description', memory.description)" : "to_jsonb(memory) - 'description_embedding'"} AS memory
      FROM (${ranked}) AS ranked JOIN memory USING (uuid)
    `;
  }
}