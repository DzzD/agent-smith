import { randomUUID } from 'node:crypto';
import { DbQueryObject } from '../../app/db/DbQueryObject.js';

export class DbQueryAdminLocalAgents extends DbQueryObject
{
  constructor()
  {
    super('agent_smith', randomUUID());
    this._query = `SELECT a.uuid AS agent_uuid, cfg.value #>> '{}' AS endpoint, acc.token_hash,
        COALESCE(enabled.value = 'true'::jsonb, false) AS admin_enabled,
        enabled.key IS NOT NULL AS has_admin_override
      FROM public.agent a
      JOIN public.agent_config cfg ON cfg.agent_uuid = a.uuid AND cfg.key = 'AGENT_API_PUBLIC_URL'
      LEFT JOIN public.agent_config enabled ON enabled.agent_uuid = a.uuid AND enabled.key = 'AGENT_ADMIN_API_ENABLED'
      LEFT JOIN public.agent_account acc ON acc.agent_uuid = a.uuid AND acc.login = $1 AND acc.revoked_at IS NULL
      WHERE jsonb_typeof(cfg.value) = 'string'`;
  }

  async list(login, uuid = null)
  {
    const agents = [];
    try
    {
      await this.search('($2::uuid IS NULL OR agent_uuid = $2)', [login, uuid]);
      for (let row; (row = await this.next());) agents.push(row);
      return agents;
    }
    finally
    {
      this.close();
    }
  }
}
