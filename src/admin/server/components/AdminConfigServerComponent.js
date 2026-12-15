import { AgentConfig } from '../../../AgentConfig.js';
import { AgentAgentConfig } from '../../../app/db/models/AgentAgentConfig.js';
import { AgentGlobalConfig } from '../../../app/db/models/AgentGlobalConfig.js';
import { DbQueryAdminAgents } from '../../db/DbQueryAdminAgents.js';
import { DbQueryAdminAgentConfig } from '../../db/DbQueryAdminAgentConfig.js';
import { AdminApiServerComponent } from './AdminApiServerComponent.js';

export class AdminConfigServerComponent extends AdminApiServerComponent
{
  async start()
  {
    this.route('get', '/config', this.list.bind(this));
    this.route('get', '/agents/:uuid/config', this.list.bind(this));
    this.route('put', '/config/:key', this.saveGlobal.bind(this), { admin: true });
    this.route('patch', '/config/:key', this.updateGlobalValue.bind(this), { admin: true });
    this.route('delete', '/config/:key', this.removeGlobal.bind(this), { admin: true });
    this.route('put', '/agents/:uuid/config/:key', this.saveOverride.bind(this), { admin: true });
    this.route('delete', '/agents/:uuid/config/:key', this.resetOverride.bind(this), { admin: true });
  }

  #checkKey(key)
  {
    if (!/^[A-Z][A-Z0-9_]{0,127}$/.test(key) || AgentConfig.isBootstrap(key))
    {
      throw new TypeError('Invalid configuration key or key reserved for startup.');
    }
  }

  async #agentExists(uuid)
  {
    if (!this.isUuid(uuid)) throw new TypeError('Invalid agent ID.');
    return (await new DbQueryAdminAgents().list(uuid)).length > 0;
  }

  async list(request, response)
  {
    const uuid = request.params.uuid ?? null;
    if (uuid && !await this.#agentExists(uuid)) return response.status(404).json({ error: 'Agent not found.' });
    return response.json(await new DbQueryAdminAgentConfig().list(uuid));
  }

  async saveGlobal(request, response)
  {
    const { key } = request.params;
    const { description = '', value, unset } = request.body ?? {};
    this.#checkKey(key);
    if (AgentConfig.isAgentOnly(key)) throw new TypeError('This setting is only available for individual agents.');
    if (typeof description !== 'string' || description.length > 2000) throw new TypeError('Invalid description.');
    if (unset === true || value !== undefined)
    {
      const next = unset === true ? undefined : value;
      AgentConfig.validate(key, next);
      await new AgentGlobalConfig().set(key, description, next);
    }
    else
    {
      await new AgentGlobalConfig().describe(key, description);
    }
    return response.status(204).end();
  }

  async saveOverride(request, response)
  {
    const { uuid, key } = request.params;
    const { value, description = '' } = request.body ?? {};
    this.#checkKey(key);
    if (value === undefined) throw new TypeError('A value is required.');
    if (typeof description !== 'string' || description.length > 2000) throw new TypeError('Invalid description.');
    AgentConfig.validate(key, value);
    if (!await this.#agentExists(uuid)) return response.status(404).json({ error: 'Agent not found.' });
    await new AgentAgentConfig().set(uuid, key, value, { description });
    return response.status(204).end();
  }

  async updateGlobalValue(request, response)
  {
    const { key } = request.params;
    const { value, unset } = request.body ?? {};
    this.#checkKey(key);
    if (unset !== true && value === undefined) throw new TypeError('A value is required.');
    const next = unset === true ? undefined : value;
    AgentConfig.validate(key, next);
    if (!await new AgentGlobalConfig().setValue(key, next))
    {
      return response.status(404).json({ error: 'Unknown setting.' });
    }
    return response.status(204).end();
  }

  async resetOverride(request, response)
  {
    const { uuid, key } = request.params;
    this.#checkKey(key);
    if (!await this.#agentExists(uuid)) return response.status(404).json({ error: 'Agent not found.' });
    await new AgentAgentConfig().reset(uuid, key);
    return response.status(204).end();
  }

  async removeGlobal(request, response)
  {
    const { key } = request.params;
    this.#checkKey(key);
    await new AgentGlobalConfig().remove(key);
    return response.status(204).end();
  }
}
