/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { createHash } from 'node:crypto';
import { CoreAgentChromeUser } from '../../../core/db/models/CoreAgentChromeUser.js';
import { AgentAgent } from './AgentAgent.js';

export class AgentChromeUser extends CoreAgentChromeUser
{
  static isValidLogin(login)
  {
    return typeof login === 'string' && /^[A-Za-z0-9._@-]{1,80}$/.test(login);
  }

  static hashToken(token)
  {
    return createHash('sha256').update(token).digest('hex');
  }

  static async #findAgentUuid(agentUid)
  {
    const agent = new AgentAgent();
    try
    {
      await agent.search('uid = $1', [agentUid], { limit: 1 });
      return await agent.next() ? agent.uuid : null;
    }
    finally
    {
      agent.close();
    }
  }

  static async authenticate(agentUid, login, tokenHash)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return null;
    const user = new AgentChromeUser();
    try
    {
      await user.search('agent_uuid = $1 AND login = $2 AND token_hash = $3 AND revoked_at IS NULL', [agentUuid, login, tokenHash]);
      return await user.next() ? { uuid: user.uuid, agentUuid: user.agentUuid, login: user.login, fullName: user.fullName } : null;
    }
    finally
    {
      user.close();
    }
  }

  static async list(agentUid)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return [];
    const user = new AgentChromeUser();
    const users = [];
    try
    {
      await user.search('agent_uuid = $1', [agentUuid]);
      while (await user.next())
      {
        users.push({ login: user.login, fullName: user.fullName, revokedAt: user.revokedAt });
      }
      return users;
    }
    finally
    {
      user.close();
    }
  }

  static async add(agentUid, login, tokenHash, fullName)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return false;
    const user = new AgentChromeUser();
    user.agentUuid = agentUuid;
    user.login = login;
    user.tokenHash = tokenHash;
    user.fullName = fullName;
    return user.save();
  }

  static async updateFullName(agentUid, login, fullName)
  {
    return this.#update(agentUid, login, user => { user.fullName = fullName; });
  }

  static async updateToken(agentUid, login, tokenHash)
  {
    return this.#update(agentUid, login, user =>
    {
      if (tokenHash !== null) user.tokenHash = tokenHash;
      user.revokedAt = tokenHash === null ? new Date() : null;
    });
  }

  static async #update(agentUid, login, editUser)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return false;
    const user = new AgentChromeUser();
    try
    {
      await user.search('agent_uuid = $1 AND login = $2', [agentUuid, login]);
      if (!await user.next()) return false;
      editUser(user);
      return await user.save();
    }
    finally
    {
      user.close();
    }
  }
}
