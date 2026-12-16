import { randomUUID } from 'node:crypto';
import { DbQueryObject } from '../DbQueryObject.js';
import { AgentAccount } from '../models/AgentAccount.js';

export class DbQueryAgentAccounts extends DbQueryObject
{
  constructor()
  {
    super('agent_smith', randomUUID());
    this._query = `SELECT to_jsonb(account) - 'token_hash' AS account, account.login, account.revoked_at,
      COALESCE(array_agg(permission.permission ORDER BY permission.permission)
        FILTER (WHERE permission.permission IS NOT NULL), ARRAY[]::text[]) AS permissions
      FROM agent_account account
      LEFT JOIN agent_account_permission permission ON permission.agent_account_uuid = account.uuid
      WHERE account.agent_uuid = $1 AND ($2::text IS NULL OR
        (account.login = $2 AND account.token_hash = $3 AND account.revoked_at IS NULL))
      GROUP BY account.uuid`;
    this.addDbObject(AgentAccount, 'account', 'account');
  }

  async list(agentUuid, { login = null, tokenHash = null } = {})
  {
    try
    {
      await this.search(null, [agentUuid, login, tokenHash], { order: 'login' });
      const accounts = [];
      for (let row; (row = await this.next());)
      {
        const { uuid, agentUuid, login, fullName } = this.account;
        accounts.push({ uuid, agentUuid, login, fullName, revokedAt: row.revoked_at, permissions: row.permissions });
      }
      return accounts;
    }
    finally
    {
      this.close();
    }
  }
}