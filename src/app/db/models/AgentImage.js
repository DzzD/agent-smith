import { DbObject } from '../DbObject.js';

export class AgentImage extends DbObject
{
  _databaseName = 'agent_smith';

  async find(uuid, type)
  {
    const [image] = await this.executeStatement(`SELECT content_type, content
      FROM public.agent_image WHERE agent_uuid = $1 AND type = $2`, [uuid, type]);
    return image;
  }

  async replace(uuid, type, contentType, content)
  {
    const bytes = { toPostgres: () => content, toJSON: () => '[image]' };
    await this.executeStatement(`INSERT INTO public.agent_image (agent_uuid, type, content_type, content)
      VALUES ($1, $2, $3, $4) ON CONFLICT (agent_uuid, type) DO UPDATE
      SET content_type = EXCLUDED.content_type, content = EXCLUDED.content`, [uuid, type, contentType, bytes]);
  }

  async remove(uuid, type)
  {
    await this.executeStatement('DELETE FROM public.agent_image WHERE agent_uuid = $1 AND type = $2', [uuid, type]);
  }
}
