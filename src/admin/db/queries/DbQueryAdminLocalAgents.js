import { randomUUID } from 'node:crypto';
import { DbQueryObject } from '../../../app/db/DbQueryObject.js';
import { AgentAccount } from '../../../app/db/models/AgentAccount.js';
import { AgentAgentConfig } from '../../../app/db/models/AgentAgentConfig.js';

export class DbQueryAdminLocalAgents extends DbQueryObject
{
  constructor()
  {
    super('agent_smith', randomUUID());
    this._query = `SELECT cfg.agent_uuid, to_jsonb(cfg) AS config, COALESCE(to_jsonb(enabled), '{}'::jsonb) AS enabled,
        COALESCE(jsonb_build_object('token_hash', acc.token_hash), '{}'::jsonb) AS account
      FROM public.agent_config cfg
      LEFT JOIN public.agent_config enabled ON enabled.agent_uuid = cfg.agent_uuid AND enabled.key = 'AGENT_ADMIN_API_ENABLED'
      LEFT JOIN public.agent_account acc ON acc.agent_uuid = cfg.agent_uuid AND acc.login = $1 AND acc.revoked_at IS NULL
      WHERE cfg.key = 'AGENT_API_PUBLIC_URL' AND jsonb_typeof(cfg.value) = 'string'`;
    this.addDbObject(AgentAgentConfig, 'config', 'config');
    this.addDbObject(AgentAgentConfig, 'enabled', 'enabled');
    this.addDbObject(AgentAccount, 'account', 'account');
  }

  async list(login, uuid = null)
  {
    const agents = [];
    try
    {
      await this.search('($2::uuid IS NULL OR agent_uuid = $2)', [login, uuid]);
      while (await this.next())
      {
        agents.push({ agent_uuid: this.config.agentUuid, endpoint: this.config.value, token_hash: this.account.tokenHash,
          admin_enabled: this.enabled.value === true, has_admin_override: this.enabled.key != null });
      }
      return agents;
    }
    finally
    {
      this.close();
    }
  }
}
