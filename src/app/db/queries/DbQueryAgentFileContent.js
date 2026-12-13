import { DbQueryObject } from '../DbQueryObject.js';
import { AgentFile } from '../models/AgentFile.js';

export class DbQueryAgentFileContent extends DbQueryObject
{
  constructor(connectionUid = 'default')
  {
    super('agent_smith', connectionUid);

    this._query = `
      SELECT
        jsonb_build_object(
          'uuid', file.uuid,
          'agent_uuid', file.agent_uuid,
          'stream_uuid', file.stream_uuid,
          'event_uuid', file.event_uuid,
          'name', file.name,
          'mime_type', file.mime_type,
          'description', file.description,
          'owner', file.owner,
          'permanent', file.permanent,
          'scope', file.scope,
          'active', file.active,
          'created_at', file.created_at,
          'updated_at', file.updated_at
        ) AS file,
        file.agent_uuid AS agent_uuid,
        file.stream_uuid AS stream_uuid,
        file.active AS active,
        file.scope AS scope,
        file.name AS name,
        file.data AS file_data
      FROM file
    `;

    this.addDbObject(AgentFile, 'file', 'file');
  }

  async next()
  {
    const row = await super.next();

    if (row)
    {
      this.file.data = this.getFieldValue('file_data');
      this.file.__data = this.file.data;
    }

    return row;
  }
}