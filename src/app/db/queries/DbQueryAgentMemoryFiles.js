import { DbQueryObject } from '../DbQueryObject.js';
import { AgentMemoryFile } from '../models/AgentMemoryFile.js';

export class DbQueryAgentMemoryFiles extends DbQueryObject
{
  constructor(connectionUid = 'default')
  {
    super('agent_smith', connectionUid);

    this._query = `
      SELECT
        jsonb_build_object(
          'uuid', memory_file.uuid,
          'memory_uuid', memory_file.memory_uuid,
          'name', memory_file.name,
          'mime_type', memory_file.mime_type,
          'description', memory_file.description,
          'created_at', memory_file.created_at,
          'updated_at', memory_file.updated_at
        ) AS memory_file,
        memory_file.memory_uuid AS memory_uuid,
        octet_length(memory_file.data) AS size
      FROM memory_file
    `;

    this.addDbObject(AgentMemoryFile, 'memoryFile', 'memory_file');
  }

  async next()
  {
    const row = await super.next();
    this.size = row ? Number(this.getFieldValue('size') ?? 0) : 0;
    return row;
  }
}
