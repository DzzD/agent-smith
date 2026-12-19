/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { createHash, randomUUID } from 'node:crypto';
import { CoreAgentAccount } from '../../../core/db/models/CoreAgentAccount.js';
import { AgentAgent } from './AgentAgent.js';
import { AgentAccountPermission } from './AgentAccountPermission.js';
import { DbManager } from '../DbManager.js';
import { DbQueryAgentAccounts } from '../queries/DbQueryAgentAccounts.js';

export class AgentAccount extends CoreAgentAccount
{
  static permissionNames = Object.freeze(['browser-extension:use', 'statistics:read', 'agent-admin:read', 'agent-admin:write', 'docker:use']);
  static #permissionSet = new Set(AgentAccount.permissionNames);

  static isValidLogin(login)
  {
    return typeof login === 'string' && /^[A-Za-z0-9._@-]{1,80}$/.test(login);
  }

  static isValidPermission(permission)
  {
    return typeof permission === 'string' && AgentAccount.#permissionSet.has(permission);
  }

  static hashToken(token)
  {
    return createHash('sha256').update(token).digest('hex');
  }

  static async authenticate(agentUid, login, tokenHash)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return null;
    if (typeof login !== 'string' || typeof tokenHash !== 'string') return null;
    const [account] = await new DbQueryAgentAccounts().list(agentUuid, { login, tokenHash });
    return account ?? null;
  }

  static async list(agentUid)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return [];
    return new DbQueryAgentAccounts().list(agentUuid);
  }

  static async add(agentUid, login, tokenHash, fullName)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return false;
    const connectionUid = randomUUID();
    const account = new AgentAccount(connectionUid);
    account.agentUuid = agentUuid;
    account.login = login;
    account.tokenHash = tokenHash;
    account.fullName = fullName;
    try
    {
      return await account.save();
    }
    finally
    {
      DbManager.releaseConnection(connectionUid);
    }
  }

  async addConsoleAccount(agentUuid, login, tokenHash)
  {
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector(this._databaseName, connectionUid);
    try
    {
      await transaction.beginTransaction();
      const account = new AgentAccount(connectionUid);
      await account.search('agent_uuid = $1 AND login = $2', [agentUuid, login]);
      if (await account.next())
      {
        await transaction.commit();
        return;
      }
      account.agentUuid = agentUuid;
      account.login = login;
      account.tokenHash = tokenHash;
      account.fullName = 'Agent Smith back office';
      await account.save(true);
      for (const name of ['agent-admin:read', 'agent-admin:write'])
      {
        const permission = new AgentAccountPermission(connectionUid);
        permission.agentAccountUuid = account.uuid;
        permission.permission = name;
        await permission.save(true);
      }
      await transaction.commit();
    }
    catch (error)
    {
      await transaction.rollback().catch(() => {});
      throw error;
    }
    finally
    {
      transaction.close();
    }
  }

  static async updateFullName(agentUid, login, fullName)
  {
    return await this.#update(agentUid, login, (account) =>
    {
      account.fullName = fullName;
    });
  }

  static async updateToken(agentUid, login, tokenHash)
  {
    return await this.#update(agentUid, login, (account) =>
    {
      if (tokenHash !== null) account.tokenHash = tokenHash;
      account.revokedAt = tokenHash === null ? new Date() : null;
    });
  }

  static async grantPermission(agentUid, login, permission)
  {
    return this.#updatePermission(agentUid, login, permission, true);
  }

  static async revokePermission(agentUid, login, permission)
  {
    return this.#updatePermission(agentUid, login, permission, false);
  }

  static async #updatePermission(agentUid, login, name, grant)
  {
    return this.#update(agentUid, login, async (account, connectionUid) =>
    {
      const permission = new AgentAccountPermission(connectionUid);
      await permission.search('agent_account_uuid = $1 AND permission = $2', [account.uuid, name]);
      const exists = await permission.next();
      if (grant && !exists)
      {
        permission.agentAccountUuid = account.uuid;
        permission.permission = name;
        await permission.save(true);
      }
      else if (!grant && exists) await permission.delete();
      return true;
    }, false);
  }

  static async #findAgentUuid(agentUid)
  {
    const agent = new AgentAgent(randomUUID());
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

  static async #update(agentUid, login, editAccount, saveAccount = true)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return false;
    const connectionUid = randomUUID();
    const transaction = DbManager.getConnector('agent_smith', connectionUid);
    try
    {
      await transaction.beginTransaction();
      const account = new AgentAccount(connectionUid);
      await account.search('agent_uuid = $1 AND login = $2 FOR UPDATE', [agentUuid, login]);
      let result = false;
      if (await account.next())
      {
        result = await editAccount(account, connectionUid);
        if (saveAccount) result = await account.save();
      }
      await transaction.commit();
      return result;
    }
    catch (error)
    {
      await transaction.rollback().catch(() => {});
      throw error;
    }
    finally
    {
      transaction.close();
    }
  }
}
