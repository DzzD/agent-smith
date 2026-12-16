import { AgentConfig } from '../../../AgentConfig.js';
import { AgentAgentConfig } from '../../../app/db/models/AgentAgentConfig.js';
import { AgentGlobalConfig } from '../../../app/db/models/AgentGlobalConfig.js';
import { AdminConfigGroup } from '../../db/models/AdminConfigGroup.js';
import { DbQueryAdminAgents } from '../../db/queries/DbQueryAdminAgents.js';
import { DbQueryAdminAgentConfig } from '../../db/queries/DbQueryAdminAgentConfig.js';
import { AdminApiServerComponent } from './AdminApiServerComponent.js';

export class AdminConfigServerComponent extends AdminApiServerComponent
{
  async start()
  {
    this.route('get', '/config', this.list.bind(this));
    this.route('get', '/agents/:uuid/config', this.list.bind(this));
    this.route('get', '/config-groups', this.listGroups.bind(this), { admin: true });
    this.route('post', '/config-groups', this.createGroup.bind(this), { admin: true });
    this.route('patch', '/config-groups/:key', this.renameGroup.bind(this), { admin: true });
    this.route('patch', '/config-groups/:key/order', this.moveGroup.bind(this), { admin: true });
    this.route('delete', '/config-groups/:key', this.removeGroup.bind(this), { admin: true });
    this.route('put', '/config/:key/group', this.assignGroup.bind(this), { admin: true });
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

  #groupLabel(request)
  {
    const { label } = request.body ?? {};
    if (typeof label !== 'string' || !label.trim() || label.trim().length > 120) throw new TypeError('Invalid group name.');
    return label.trim();
  }

  async listGroups(request, response)
  {
    return response.json(await new AdminConfigGroup().list());
  }

  #groupWriteError(error, response)
  {
    const databaseError = error.originalError ?? error;
    if (databaseError.code === '23505' && databaseError.constraint === 'config_group_label_unique')
    {
      return response.status(409).json({ error: 'A configuration group with this name already exists.' });
    }
    throw error;
  }

  async createGroup(request, response)
  {
    const label = this.#groupLabel(request);
    try
    {
      const group = await new AdminConfigGroup().create(label);
      return response.status(201).json(group);
    }
    catch (error)
    {
      return this.#groupWriteError(error, response);
    }
  }

  async renameGroup(request, response)
  {
    const label = this.#groupLabel(request);
    try
    {
      if (!await new AdminConfigGroup().rename(request.params.key, label))
      {
        return response.status(404).json({ error: 'Unknown configuration group.' });
      }
      return response.status(204).end();
    }
    catch (error)
    {
      return this.#groupWriteError(error, response);
    }
  }

  async removeGroup(request, response)
  {
    if (!await new AdminConfigGroup().remove(request.params.key))
    {
      return response.status(404).json({ error: 'Unknown configuration group.' });
    }
    return response.status(204).end();
  }

  async moveGroup(request, response)
  {
    const { direction } = request.body ?? {};
    if (!['up', 'down'].includes(direction)) throw new TypeError('Invalid move.');
    const groups = await new AdminConfigGroup().move(request.params.key, direction);
    if (!groups) return response.status(404).json({ error: 'Unknown configuration group.' });
    return response.json(groups);
  }

  async assignGroup(request, response)
  {
    const { key } = request.params;
    const { groupKey } = request.body ?? {};
    this.#checkKey(key);
    if (groupKey !== null && (typeof groupKey !== 'string' || !/^[a-z0-9-]{1,128}$/.test(groupKey)))
    {
      throw new TypeError('Invalid configuration group.');
    }
    if (!await new AdminConfigGroup().assign(key, groupKey))
    {
      return response.status(404).json({ error: 'Unknown setting or configuration group.' });
    }
    return response.status(204).end();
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
