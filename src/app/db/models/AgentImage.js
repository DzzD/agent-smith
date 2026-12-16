import { randomUUID } from 'node:crypto';
import { CoreAgentAgentImage } from '../../../core/db/models/CoreAgentAgentImage.js';

export class AgentImage extends CoreAgentAgentImage
{
  _databaseName = 'agent_smith';

  async #findRow(image, uuid, type)
  {
    await image.search('agent_uuid = $1 AND type = $2', [uuid, type]);
    return image.next();
  }

  async find(uuid, type)
  {
    const image = new AgentImage(randomUUID());
    try
    {
      if (await this.#findRow(image, uuid, type)) return { content_type: image.contentType, content: image.content };
    }
    finally
    {
      image.close();
    }
  }

  async replace(uuid, type, contentType, content)
  {
    const image = new AgentImage(randomUUID());
    try
    {
      const exists = await this.#findRow(image, uuid, type);
      image.agentUuid = uuid;
      image.type = type;
      image.contentType = contentType;
      image.content = { toPostgres: () => content, toJSON: () => '[image]' };
      try
      {
        await image.save(!exists);
      }
      catch (error)
      {
        if (exists || error.originalError?.code !== '23505' || !await this.#findRow(image, uuid, type)) throw error;
        image.contentType = contentType;
        image.content = { toPostgres: () => content, toJSON: () => '[image]' };
        await image.save();
      }
    }
    finally
    {
      image.close();
    }
  }

  async remove(uuid, type)
  {
    const image = new AgentImage(randomUUID());
    try
    {
      if (await this.#findRow(image, uuid, type)) await image.delete();
    }
    finally
    {
      image.close();
    }
  }
}
