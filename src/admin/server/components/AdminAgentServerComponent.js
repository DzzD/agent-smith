import { AgentAccount } from '../../../app/db/models/AgentAccount.js';
import { AdminAgentConnection } from '../../db/models/AdminAgentConnection.js';
import { DbQueryAdminAgentOrder } from '../../db/queries/DbQueryAdminAgentOrder.js';
import { DbQueryAdminAgents } from '../../db/queries/DbQueryAdminAgents.js';
import { AgentAdminClient } from '../AgentAdminClient.js';
import { AdminLocalAgents } from '../AdminLocalAgents.js';
import { AdminApiServerComponent } from './AdminApiServerComponent.js';

export class AdminAgentServerComponent extends AdminApiServerComponent
{
  #local = new AdminLocalAgents();

  async start()
  {
    this.route('get', '/agents', async (_, response) => response.json((await new DbQueryAdminAgents().catalog()).agents));
    this.route('get', '/agents/status', this.status.bind(this));
    this.route('post', '/agents/connect', this.connect.bind(this), { admin: true });
    this.route('patch', '/agents/:uuid/order', this.move.bind(this), { admin: true });
    this.route('get', '/agents/:uuid/information', (request, response, user) => this.information(request, response, user));
    this.route('get', '/agents/:uuid/avatar', (request, response) => this.avatar(request, response));
    this.route('put', '/agents/:uuid/avatar', (request, response) => this.saveAvatar(request, response), { admin: true, limit: '3mb' });
    this.route('delete', '/agents/:uuid/avatar', this.removeAvatar.bind(this), { admin: true });
  }

  async status(_, response)
  {
    const [manual, local] = await Promise.all([new AdminAgentConnection().list(), this.#local.list()]);
    const connections = [...new Map([...manual, ...local].map(connection => [connection.agent_uuid, connection])).values()];
    const connected = [];
    const batchSize = 8;
    for (let index = 0; index < connections.length; index += batchSize)
    {
      await Promise.all(connections.slice(index, index + batchSize).map(async connection =>
      {
        const client = new AgentAdminClient(connection, connection.agent_uuid);
        try
        {
          const information = await client.request('information');
          await information.body?.cancel();
          connected.push(connection.agent_uuid);
        }
        catch (error)
        {
          if (!error.agentStatus) throw error;
        }
      }));
    }
    return response.json(connected);
  }

  async connect(request, response)
  {
    const { agentUuid, endpoint, login, token } = request.body ?? {};
    if (agentUuid !== undefined)
    {
      if (!this.isUuid(agentUuid)) throw new TypeError('Invalid agent ID.');
      const uuid = agentUuid.toLowerCase();
      const connection = await this.#local.connect(uuid);
      await this.#information(new AgentAdminClient(connection, uuid), uuid);
      return response.json({ uuid, agents: (await new DbQueryAdminAgents().catalog()).agents });
    }
    const base = AdminLocalAgents.endpoint(endpoint);
    if (!base)
    {
      throw new TypeError('Enter a valid HTTP or HTTPS URL.');
    }
    if (!AgentAccount.isValidLogin(login) || typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token))
    {
      throw new TypeError('Invalid agent username or access token.');
    }

    const client = new AgentAdminClient({ endpoint: base, login, access_token: token });
    const agent = await client.json('information');
    if (!this.isUuid(agent?.uuid) || typeof agent.uid !== 'string' || typeof agent.name !== 'string' ||
      agent.uid.length > 200 || agent.name.length > 500)
    {
      return response.status(502).json({ error: 'Invalid agent identity.' });
    }
    const uuid = agent.uuid.toLowerCase();
    await new AdminAgentConnection().saveConnection({ uuid, uid: agent.uid, name: agent.name }, base, login, token);
    return response.json({ uuid, agents: (await new DbQueryAdminAgents().catalog()).agents });
  }

  async move(request, response)
  {
    const { uuid } = request.params;
    const { direction } = request.body ?? {};
    if (!this.isUuid(uuid) || !['up', 'down'].includes(direction)) throw new TypeError('Invalid move.');
    const { agents } = await new DbQueryAdminAgents().catalog();
    const index = agents.findIndex(agent => agent.uuid === uuid);
    if (index < 0) return response.status(404).json({ error: 'Agent not found.' });
    const target = index + (direction === 'up' ? -1 : 1);
    if (target < 0 || target >= agents.length) return response.json(agents);
    const previousUuids = agents.map(agent => agent.uuid);
    [agents[index], agents[target]] = [agents[target], agents[index]];
    if (!await new DbQueryAdminAgentOrder().updateOrder(agents.map(agent => agent.uuid), previousUuids))
    {
      return response.status(409).json({ error: 'The order has changed. Try again.' });
    }
    return response.json(agents);
  }

  async #client(uuid)
  {
    if (!this.isUuid(uuid)) throw new TypeError('Invalid agent ID.');
    const [local] = await this.#local.list(uuid);
    const connection = local ?? await new AdminAgentConnection().find(uuid);
    if (!connection) throw Object.assign(new Error('Use Connect agent to connect this agent.'), { agentStatus: 409 });
    return new AgentAdminClient(connection, uuid);
  }

  async information(request, response, user)
  {
    const uuid = request.params.uuid;
    const agent = await this.#information(await this.#client(uuid), uuid);
    const { uid, name, publicUrl, profilePrompt, skills, hasAvatar, canEditAvatar } = agent;
    return response.json({ uuid, uid, name, publicUrl: typeof publicUrl === 'string' ? publicUrl : null,
      profilePrompt: typeof profilePrompt === 'string' ? profilePrompt : null,
      skills: Array.isArray(skills) ? skills.filter(skill => typeof skill?.name === 'string' && typeof skill.loadOnDemand === 'boolean')
        .map(({ name, description, loadOnDemand }) => ({ name, description: typeof description === 'string' ? description : null, loadOnDemand })) : null,
      hasAvatar: hasAvatar === true, canEditAvatar: user.is_admin && canEditAvatar === true });
  }

  async #information(client, uuid)
  {
    const agent = await client.json('information');
    if (agent?.uuid !== uuid) throw Object.assign(new Error('Invalid agent identity.'), { agentStatus: 502 });
    return agent;
  }

  async avatar(request, response)
  {
    const client = await this.#client(request.params.uuid);
    const avatar = await client.request('avatar');
    const type = avatar.headers.get('content-type');
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(type))
    {
      await avatar.body?.cancel();
      return response.status(502).json({ error: 'Invalid image format.' });
    }
    const bytes = await client.read(avatar, 2 * 1024 * 1024);
    return response.set('X-Content-Type-Options', 'nosniff').type(type).send(bytes);
  }

  async saveAvatar(request, response)
  {
    const client = await this.#client(request.params.uuid);
    const { type, content } = request.body ?? {};
    if (typeof type !== 'string' || typeof content !== 'string') throw new TypeError('Invalid image.');
    await client.request('avatar', { method: 'PUT', body: { type, content } });
    return response.sendStatus(204);
  }

  async removeAvatar(request, response)
  {
    const client = await this.#client(request.params.uuid);
    await client.request('avatar', { method: 'DELETE' });
    return response.sendStatus(204);
  }
}
