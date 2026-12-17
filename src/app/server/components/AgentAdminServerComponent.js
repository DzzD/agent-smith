import express from 'express';
import sharp from 'sharp';
import { AgentAgent } from '../../db/models/AgentAgent.js';
import { AgentImage } from '../../db/models/AgentImage.js';
import { DbQueryAdminAgentConfig } from '../../../admin/db/queries/DbQueryAdminAgentConfig.js';
import { ServerComponent } from '../ServerComponent.js';

export class AgentAdminServerComponent extends ServerComponent
{
  path = '/agent-admin';
  permission = 'agent-admin:read';
  #parseAvatar = express.json({ limit: '3mb' });

  constructor(agent, isEnabled)
  {
    super();
    this.agent = agent;
    this.isEnabled = isEnabled;
  }

  async handle(request, response, account)
  {
    response.set('Cache-Control', 'no-store');
    const identity = await new AgentAgent().findIdentity({ uid: this.agent.agentUid });
    if (!identity) return response.sendStatus(404);
    response.set('X-Smith-Agent-UUID', identity.uuid);
    const expected = request.get('x-smith-agent-uuid');
    if (expected && expected !== identity.uuid) return response.sendStatus(409);

    const canEditAvatar = account.permissions.includes('agent-admin:write');
    const images = new AgentImage();
    if (request.method === 'GET' && request.path === '/information')
    {
      const avatar = await images.find(identity.uuid, 'avatar');
      const name = this.agent.settings?.runtime?.liveModel
        ? (await this.agent.settings.agent.agentName) || this.agent.defaultName
        : this.agent.name;
      const publicUrl = await this.agent.settings?.agent?.api?.publicUrl;
      const profilePrompt = this.agent.profilePrompt?.trim() || null;
      const skills = Array.from(this.agent.skills.values(), ({ name, description, loadOnDemand }) => ({ name, description, loadOnDemand }));
      return response.json({ ...identity, name, publicUrl: publicUrl || null, profilePrompt, skills, hasAvatar: Boolean(avatar), canEditAvatar });
    }
    if (request.method === 'GET' && request.path === '/config')
    {
      return response.json(await new DbQueryAdminAgentConfig().list(identity.uuid));
    }
    if (request.method === 'GET' && request.path === '/avatar')
    {
      const avatar = await images.find(identity.uuid, 'avatar');
      if (!avatar) return response.sendStatus(404);
      return response.set('X-Content-Type-Options', 'nosniff').type(avatar.content_type).send(avatar.content);
    }
    if (request.method === 'DELETE' && request.path === '/avatar')
    {
      if (!canEditAvatar) return response.sendStatus(403);
      await images.remove(identity.uuid, 'avatar');
      return response.sendStatus(204);
    }
    if (request.method === 'PUT' && request.path === '/avatar')
    {
      if (!canEditAvatar) return response.sendStatus(403);
      try
      {
        await new Promise((resolve, reject) => this.#parseAvatar(request, response, error => error ? reject(error) : resolve()));
        const { content, type } = request.body ?? {};
        const bytes = this.#decodeAvatar(type, content);
        const avatar = await this.#resizeAvatar(bytes);
        await images.replace(identity.uuid, 'avatar', 'image/png', avatar);
        return response.sendStatus(204);
      }
      catch (error)
      {
        if (error.status === 413) return response.sendStatus(413);
        if (error instanceof SyntaxError || error instanceof TypeError) return response.status(400).json({ error: 'Invalid image.' });
        throw error;
      }
    }
    return response.sendStatus(404);
  }

  #decodeAvatar(type, encoded)
  {
    if (typeof encoded !== 'string' || encoded.length > 2796204 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
    {
      throw new TypeError('Invalid avatar');
    }
    const bytes = Buffer.from(encoded, 'base64');
    const signatures = {
      'image/png': bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
      'image/jpeg': bytes.subarray(0, 3).toString('hex') === 'ffd8ff',
      'image/gif': /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString('ascii')),
      'image/webp': bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP',
    };
    if (bytes.length > 2097152 || !Object.hasOwn(signatures, type) || !signatures[type]) throw new TypeError('Invalid avatar');
    return bytes;
  }

  async #resizeAvatar(bytes)
  {
    try
    {
      return await sharp(bytes, { limitInputPixels: 25_000_000 }).rotate().resize(512, 512, { fit: 'cover' }).png().toBuffer();
    }
    catch (error)
    {
      throw new TypeError('Invalid avatar', { cause: error });
    }
  }
}
