/*
 * ONE-SHOT GENERATED FILE
 *
 * This file is generated once and can be freely modified.
 * You may add your own rules, methods, or overrides here.
 *
 * If this file is deleted, it can be generated again by re-running app-core.
 */

import { createHash } from 'node:crypto';
import { CoreAgentAccount } from '../../../core/db/models/CoreAgentAccount.js';
import { AgentAgent } from './AgentAgent.js';
import { DbManager } from '../DbManager.js';

export class AgentAccount extends CoreAgentAccount
{
  static permissionNames = Object.freeze(['browser-extension:use', 'statistics:read', 'agent-admin:read', 'agent-admin:write']);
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
    const client = await DbManager.getClient();
    const result = await client.query(`
      SELECT a.uuid, a.agent_uuid, a.login, a.full_name, a.revoked_at,
        COALESCE(array_agg(p.permission ORDER BY p.permission) FILTER (WHERE p.permission IS NOT NULL), ARRAY[]::text[]) AS permissions
      FROM agent_account a
      LEFT JOIN agent_account_permission p ON p.agent_account_uuid = a.uuid
      WHERE a.agent_uuid = $1 AND a.login = $2 AND a.token_hash = $3 AND a.revoked_at IS NULL
      GROUP BY a.uuid, a.agent_uuid, a.login, a.full_name, a.revoked_at
      LIMIT 1
    `, [agentUuid, login, tokenHash]);
    return result.rowCount ? this.#toAccount(result.rows[0]) : null;
  }

  static async list(agentUid)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return [];
    const client = await DbManager.getClient();
    const result = await client.query(`
      SELECT a.uuid, a.agent_uuid, a.login, a.full_name, a.revoked_at,
        COALESCE(array_agg(p.permission ORDER BY p.permission) FILTER (WHERE p.permission IS NOT NULL), ARRAY[]::text[]) AS permissions
      FROM agent_account a
      LEFT JOIN agent_account_permission p ON p.agent_account_uuid = a.uuid
      WHERE a.agent_uuid = $1
      GROUP BY a.uuid, a.agent_uuid, a.login, a.full_name, a.revoked_at
      ORDER BY a.login
    `, [agentUuid]);
    return result.rows.map((row) => this.#toAccount(row));
  }

  static async add(agentUid, login, tokenHash, fullName)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return false;
    const account = new AgentAccount();
    account.agentUuid = agentUuid;
    account.login = login;
    account.tokenHash = tokenHash;
    account.fullName = fullName;
    return await account.save();
  }

  async addConsoleAccount(agentUuid, login, tokenHash)
  {
    await this.executeStatement(`WITH account AS (
        INSERT INTO public.agent_account (agent_uuid, login, token_hash, full_name)
        VALUES ($1, $2, $3, 'Agent Smith back office')
        ON CONFLICT (agent_uuid, login) DO NOTHING
        RETURNING uuid
      )
      INSERT INTO public.agent_account_permission (agent_account_uuid, permission)
      SELECT uuid, permission FROM account
      CROSS JOIN (VALUES ('agent-admin:read'), ('agent-admin:write')) AS granted(permission)`,
    [agentUuid, login, tokenHash]);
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
    const account = await this.#findByLogin(agentUid, login);
    if (!account) return false;
    const client = await DbManager.getClient();
    await client.query(
      'INSERT INTO agent_account_permission (agent_account_uuid, permission) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [account.uuid, permission]
    );
    return true;
  }

  static async revokePermission(agentUid, login, permission)
  {
    const account = await this.#findByLogin(agentUid, login);
    if (!account) return false;
    const client = await DbManager.getClient();
    await client.query('DELETE FROM agent_account_permission WHERE agent_account_uuid = $1 AND permission = $2', [account.uuid, permission]);
    return true;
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

  static async #findByLogin(agentUid, login)
  {
    const agentUuid = await this.#findAgentUuid(agentUid);
    if (!agentUuid) return null;
    const account = new AgentAccount();
    try
    {
      await account.search('agent_uuid = $1 AND login = $2', [agentUuid, login], { limit: 1 });
      return await account.next() ? account : null;
    }
    finally
    {
      if (account._searchConnector) account.close();
    }
  }

  static async #update(agentUid, login, editAccount)
  {
    const account = await this.#findByLogin(agentUid, login);
    if (!account) return false;
    editAccount(account);
    return await account.save();
  }

  static #toAccount(row)
  {
    return {
      uuid: row.uuid,
      agentUuid: row.agent_uuid,
      login: row.login,
      fullName: row.full_name,
      revokedAt: row.revoked_at,
      permissions: Array.isArray(row.permissions) ? row.permissions : [],
    };
  }
}
